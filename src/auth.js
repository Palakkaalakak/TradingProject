import {localWorkspace} from './github-sync.js';

const encoder=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const hash=async value=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const equal=(a,b)=>a.length===b.length&&[...a].reduce((n,c,i)=>n|(c.charCodeAt(0)^b.charCodeAt(i)),0)===0;
const password=value=>typeof value==='string'&&value.length>=12&&value.length<=128;
function usernameKey(value){
 const candidate=typeof value==='string'?value.trim():'';
 return /^[A-Za-z0-9][A-Za-z0-9_.-]{2,47}$/.test(candidate)?candidate.toLowerCase():null;
}
const usernameHint='Use 3–48 letters, numbers, dots, underscores or hyphens, starting with a letter or number.';
const loginKey=value=>typeof value==='string'&&value.length<=254?value.trim().toLowerCase():'';
const stamp=()=>new Date().toISOString();
async function digest(value,salt){
 const key=await crypto.subtle.importKey('raw',encoder.encode(value),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encoder.encode(salt),iterations:100000},key,256));
}
async function matches(value,record){
 const candidate=await digest(value,record?.salt??'unavailable');
 return Boolean(record&&equal(candidate,record.digest));
}

export function installAuth(app,{query,json,ok,fail}){
 const getInstall=c=>query(c,'SELECT * FROM installation WHERE id=1').first();
 const getAccount=(c,username)=>query(c,'SELECT * FROM accounts WHERE username=?',username).first();
 function findLogin(c,username,login){
  if(username)return getAccount(c,username);
  // An old address can identify an existing account, but cannot create one.
  return login.includes('@')?query(c,'SELECT * FROM accounts WHERE legacy_login=?',login).first():null;
 }
 const sessionToken=c=>/^Bearer ([a-f0-9]{64})$/.exec(c.req.header('authorization')??'')?.[1];
 const event=(c,actor,workspace,action)=>query(c,'INSERT INTO account_events VALUES (?,?,?,?,?)',crypto.randomUUID(),actor,workspace,action,stamp());
 async function issue(c,actor,workspace=null,verified=null){
  const token=random(), ttl=workspace?7_200_000:43_200_000, prior=sessionToken(c);
  const batch=[query(c,'DELETE FROM sessions WHERE expires<=?',Date.now())];
  if(prior)batch.push(query(c,'DELETE FROM sessions WHERE hash=?',await hash(prior)));
  const session=[await hash(token),actor,Date.now()+ttl,workspace];
  const insert=verified?query(c,`INSERT INTO sessions(hash,account,expires,workspace) SELECT ?,?,?,?
   WHERE EXISTS(SELECT 1 FROM accounts WHERE id=? AND digest=? AND salt=? AND disabled=0)
   AND NOT EXISTS(SELECT 1 FROM installation WHERE id=1 AND setup_pending=1)`,...session,actor,verified.digest,verified.salt)
   :query(c,'INSERT INTO sessions(hash,account,expires,workspace) VALUES (?,?,?,?)',...session);
  const inserted=batch.push(insert)-1;
  if(workspace)batch.push(event(c,actor,workspace,'Admin workspace opened'));
  const results=await c.env.DB.batch(batch);
  if(!results[inserted].meta.changes)throw fail('Incorrect username or password.',401);
  return c.json({ok:true,token});
 }
 app.use('/api/*',async(c,next)=>{
  c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');
  if(!['GET','HEAD'].includes(c.req.method)){
   const origin=c.req.header('origin');
   if((origin&&origin!==new URL(c.req.url).origin)||['cross-site','same-site'].includes(c.req.header('sec-fetch-site')))throw fail('Origin not allowed.',403);
  }
  const token=sessionToken(c);
  if(token){
   const row=await query(c,`SELECT w.id,w.username,w.settings,s.account actor,i.owner IS NOT NULL is_owner,a.username actor_username
    FROM sessions s JOIN accounts a ON a.id=s.account JOIN accounts w ON w.id=COALESCE(s.workspace,s.account)
    LEFT JOIN installation i ON i.id=1 AND i.owner=a.id AND i.setup_pending=0
    WHERE s.hash=? AND s.expires>? AND a.disabled=0 AND w.disabled=0
    AND (s.workspace IS NULL OR i.owner IS NOT NULL)`,await hash(token),Date.now()).first();
   if(row)c.set('account',{...row,role:row.is_owner?'admin':'member'});
  }
  await next();
 });
 const requireAccount=async(c,next)=>{if(!c.get('account'))throw fail('Sign in to access this workspace.',401);await next();};
 for(const path of ['/api/market','/api/chain','/api/work/*'])app.use(path,requireAccount);
 app.get('/api/session',async c=>{
  const a=c.get('account'), config=await getInstall(c);
  return c.json({user:a?{username:a.username,role:a.role,actor:a.actor_username,settings:JSON.parse(a.settings)}:null,
   provider:Boolean(a&&c.env.TRADIER_TOKEN),setup:!config||config.setup_pending===1,setupAllowed:localWorkspace(c)||Boolean(c.env.BOOTSTRAP_KEY),
   localhost:localWorkspace(c),restoreAllowed:localWorkspace(c)&&!config&&!await query(c,'SELECT 1 FROM accounts LIMIT 1').first(),setupKey:!localWorkspace(c),registration:config?.setup_pending===0&&config.registration===1});
 });
 app.post('/api/auth/:action',async c=>{
  const action=c.req.param('action');
  if(action==='logout'){
   const token=sessionToken(c);if(token)await query(c,'DELETE FROM sessions WHERE hash=?',await hash(token)).run();
   return c.json({ok:true});
  }
  const b=await json(c), config=await getInstall(c);
  const key=await hash(c.req.header('cf-connecting-ip')??'local'), window=Math.floor(Date.now()/900000);
  const limit=await query(c,`INSERT INTO auth_budget VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END, window=excluded.window RETURNING attempts`,key,window).first();
  if(limit.attempts>25)throw fail('Too many attempts. Try again in 15 minutes.',429);
  const login=loginKey(b.username), username=usernameKey(b.username);
  ok(login&&password(b.password),'Enter a username and a password of 12–128 characters.');
  if(action==='register'||(action==='setup'&&!login.includes('@')))ok(username,usernameHint);
  const existing=action==='register'?null:await findLogin(c,username,login);
  if(action==='setup'){
   if(config&&!config.setup_pending)throw fail('Owner setup is already complete.',409);
   if(!localWorkspace(c)&&(!c.env.BOOTSTRAP_KEY||typeof b.setupKey!=='string'||b.setupKey.length>512||!equal(await hash(b.setupKey),await hash(c.env.BOOTSTRAP_KEY))))throw fail('A valid installation key is required.',403);
   const legacy=config??await query(c,"SELECT id owner FROM accounts WHERE role='admin' ORDER BY rowid LIMIT 1").first();
   if(legacy?existing?.id!==legacy.owner:!username||existing)throw fail(legacy?'Use the existing owner username.':'Choose an unused owner username.',403);
   const id=legacy?.owner??crypto.randomUUID(),salt=random(),stored=await digest(b.password,salt);
   const batch=[];
   if(config){
    batch.push(query(c,'UPDATE accounts SET digest=?,salt=?,disabled=0 WHERE id=? AND EXISTS(SELECT 1 FROM installation WHERE id=1 AND owner=? AND setup_pending=1)',stored,salt,id,id));
    batch.push(query(c,'UPDATE installation SET setup_pending=0 WHERE id=1 AND owner=? AND setup_pending=1',id));
   }else{
    if(legacy)batch.push(query(c,'UPDATE accounts SET digest=?,salt=?,disabled=0 WHERE id=? AND NOT EXISTS(SELECT 1 FROM installation)',stored,salt,id));
    else batch.push(query(c,`INSERT INTO accounts(id,username,digest,salt,role) SELECT ?,?,?,?,'member' WHERE NOT EXISTS(SELECT 1 FROM installation)`,id,username,stored,salt));
    batch.push(query(c,'INSERT INTO installation(id,owner) SELECT 1,? WHERE NOT EXISTS(SELECT 1 FROM installation)',id));
   }
   batch.push(query(c,"INSERT INTO account_events SELECT ?,?,?,?,? WHERE changes()=1",crypto.randomUUID(),id,id,'Owner password set',stamp()));
   const results=await c.env.DB.batch(batch);
   if(!results.at(-2).meta.changes)throw fail('Owner setup is already complete.',409);
   return issue(c,id);
  }
  if(action==='login'){
   if(config?.setup_pending||!await matches(b.password,existing)||existing.disabled)throw fail('Incorrect username or password.',401);
   return issue(c,existing.id,null,existing);
  }
  if(action==='register'){
   if(!config?.registration||config.setup_pending)throw fail('New registrations are closed.',403);
   const id=crypto.randomUUID(),salt=random();
   const result=await query(c,`INSERT OR IGNORE INTO accounts(id,username,digest,salt,role)
     SELECT ?,?,?,?,'member' WHERE EXISTS(SELECT 1 FROM installation WHERE id=1 AND registration=1 AND setup_pending=0)`,id,username,await digest(b.password,salt),salt).run();
   if(!result.meta.changes)throw fail('Could not create account. Check registration or sign in.',409);
   return issue(c,id);
  }
  throw fail('Unknown action.',404);
 });
 const requireAdmin=c=>{const a=c.get('account');if(a?.role!=='admin')throw fail('Administrator access required.',403);return a;};
 app.get('/api/work/admin',async c=>{
  const a=requireAdmin(c), config=await getInstall(c);
  const accounts=(await query(c,"SELECT id,username,disabled,digest='' AS needs_password FROM accounts ORDER BY username LIMIT 500").all()).results;
  const events=(await query(c,`SELECT e.action,e.recorded,a.username actor,w.username workspace FROM account_events e
    JOIN accounts a ON a.id=e.actor LEFT JOIN accounts w ON w.id=e.workspace ORDER BY e.recorded DESC LIMIT 100`).all()).results;
  return c.json({accounts:accounts.map(x=>({...x,owner:x.id===a.actor})),events,registration:config.registration===1});
 });
 app.post('/api/work/admin/:action',async c=>{
  const a=requireAdmin(c), b=await json(c), action=c.req.param('action');
  if(action==='registration'){
   ok(typeof b.enabled==='boolean','Choose whether to allow registration.');
   await c.env.DB.batch([query(c,'UPDATE installation SET registration=? WHERE id=1',Number(b.enabled)),event(c,a.actor,null,b.enabled?'Registration opened':'Registration paused')]);
   return c.json({ok:true});
  }
  const target=await getAccount(c,usernameKey(b.username));
  if(!target)throw fail('Account not found.',404);
  if(action==='open'){
   if(target.disabled)throw fail('Enable this account before opening its workspace.',409);
   return issue(c,a.actor,target.id);
  }
  if(target.id===a.actor)throw fail('The installation owner cannot be changed here.',403);
  const batch=[];
  if(action==='reset'){
   ok(password(b.password),'Enter a new password of 12–128 characters.');
   const salt=random();batch.push(query(c,'UPDATE accounts SET digest=?,salt=? WHERE id=?',await digest(b.password,salt),salt,target.id));
  }else if(action==='disable'||action==='enable'){
   batch.push(query(c,'UPDATE accounts SET disabled=? WHERE id=?',Number(action==='disable'),target.id));
  }else throw fail('Unknown action.',404);
  batch.push(query(c,'DELETE FROM sessions WHERE account=? OR workspace=?',target.id,target.id),event(c,a.actor,target.id,action));
  // Disabling the current workspace returns the owner to their own workspace.
  await c.env.DB.batch(batch);
  if(target.id===a.id)return issue(c,a.actor,action==='disable'?a.actor:target.id);
  return c.json({ok:true});
 });
}
