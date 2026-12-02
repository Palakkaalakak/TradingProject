import {Hono} from 'hono';
import {getCookie,setCookie,deleteCookie} from 'hono/cookie';
import {marketClient,watch} from './market.js';
import {accents,backfill,presets,sizeTrade,DAY} from '../public/engine.js';
const app=new Hono(), market=marketClient(), enc=new TextEncoder();
const now=()=>new Date().toISOString();
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const equal=(a,b)=>a.length===b.length&&[...a].reduce((n,c,i)=>n|(c.charCodeAt(0)^b.charCodeAt(i)),0)===0;
async function digest(p,s){const key=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(s),iterations:100000},key,256));}
const query=(c,sql,...args)=>c.env.DB.prepare(sql).bind(...args);
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const ok=(truth,message)=>{if(!truth)throw fail(message);};
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const str=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const validSymbol=s=>typeof s==='string'&&/^[A-Z][A-Z0-9.-]{0,9}$/.test(s);
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const dayNY=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const uid=c=>c.get('account').id;
const entryClock=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',weekday:'long',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function entrySnapshot(effective,recorded,method,labels={}){
 const parts=Object.fromEntries(entryClock.formatToParts(new Date(effective)).map(p=>[p.type,p.value]));
 const date=`${parts.year}-${parts.month}-${parts.day}`, tradeDate=method==='historical-replay'?effective.slice(0,10):date;
 return {version:1,method,effective,recorded,entryDateNY:tradeDate,weekdayNY:parts.weekday,timeNY:method==='historical-replay'?null:`${parts.hour}:${parts.minute}:${parts.second}`,labels,company:null,market:{status:'missing'}};
}
const label=(v,max=100)=>typeof v==='string'?v.trim().replace(/\s+/g,' ').slice(0,max)||null:null;
function entryLabels(b){
 return {sector:label(b?.sector),industry:label(b?.industry),catalyst:label(b?.catalyst),conditions:[...new Set((label(b?.conditions,500)||'').split(',').map(x=>label(x)?.toLowerCase()).filter(Boolean))].slice(0,12)};
}
async function manualSnapshot(c,t,b,effective,recorded){
 const snapshot=entrySnapshot(effective,recorded,b.effective?'manual-backdated':'manual',entryLabels(b.entryLabels));
 if(b.effective){snapshot.market.status='not-captured-for-backdated-entry';return snapshot;}
 try{
  const {company,...quotes}=await market.entryQuotes(b.snapshotMode==='demo'?null:c.env.TRADIER_TOKEN,t.symbol,effective);
  snapshot.company=company;
  snapshot.market={status:quotes.security.status,checkedAt:now(),...quotes};
 }catch{snapshot.market={status:'provider-unavailable',source:'Tradier sandbox',checkedAt:now()};}
 return snapshot;
}
function replaySnapshot(effective,recorded,bars,source){
 const snapshot=entrySnapshot(effective,recorded,'historical-replay');
 // Entry-day high, low and close were not necessarily known at the estimated fill.
 const prior=bars.filter(bar=>bar.date<snapshot.entryDateNY&&[bar.open,bar.high,bar.low,bar.close].every(v=>num(v,.001,1e6))&&bar.low<=Math.min(bar.open,bar.close)&&bar.high>=Math.max(bar.open,bar.close)).sort((a,b)=>b.date.localeCompare(a.date))[0];
 snapshot.market={status:prior?'prior-session':'missing',source,priorSession:prior?{date:prior.date,open:prior.open,high:prior.high,low:prior.low,close:prior.close,volume:num(prior.volume,0,1e15)?prior.volume:null}:null};
 return snapshot;
}
const json=async c=>{ ok(c.req.header('content-type')?.split(';')[0]==='application/json','Expected JSON.'); const body=await c.req.text(); ok(body.length<=400000,'Request too large.'); try{return JSON.parse(body)??{};}catch{throw fail('Invalid JSON.');}};
app.onError((e,c)=>{if(!e.status)console.error(e);return c.json({error:e.status?e.message:'Unexpected server error.'},e.status||500);});
app.use('/api/*',async(c,next)=>{
 c.header('Cache-Control','no-store'); c.header('X-Content-Type-Options','nosniff');
 if(!['GET','HEAD'].includes(c.req.method)){
  const origin=c.req.header('origin'); if((origin&&origin!==new URL(c.req.url).origin)||['cross-site','same-site'].includes(c.req.header('sec-fetch-site')))throw fail('Origin not allowed.',403);
 }
 const token=getCookie(c,'verdant');
 if(token&&/^[a-f0-9]{64}$/.test(token))c.set('account',await query(c,'SELECT a.* FROM sessions s JOIN accounts a ON a.id=s.account WHERE s.hash=? AND s.expires>?',await hash(token),Date.now()).first());
 await next();
});
app.get('/api/session',c=>{const a=c.get('account');return c.json({user:a?{email:a.email,role:a.role,settings:JSON.parse(a.settings)}:null,provider:Boolean(a&&c.env.TRADIER_TOKEN),legacyAdminSetup:Boolean(!a&&c.env.ADMIN_EMAIL&&c.env.ADMIN_SETUP_KEY)});});
app.post('/api/auth/:action',async c=>{
 const action=c.req.param('action'); if(action==='logout'){const s=getCookie(c,'verdant');if(s)await query(c,'DELETE FROM sessions WHERE hash=?',await hash(s)).run();deleteCookie(c,'verdant',{path:'/'});return c.json({ok:true});}
 ok(['login','register'].includes(action),'Unknown action.');
 const body=await json(c), email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
 ok(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254&&typeof body.password==='string'&&body.password.length>=12&&body.password.length<=128,'Enter an email and a password of 12–128 characters.');
 const window=Math.floor(Date.now()/900000), key=await hash(c.req.header('cf-connecting-ip')||'local');
 const limit=await query(c,`INSERT INTO auth_budget VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END, window=excluded.window RETURNING attempts`,key,window).first();
 if(limit.attempts>25)throw fail('Too many attempts. Try again in 15 minutes.',429);
 let a=await query(c,'SELECT * FROM accounts WHERE email=?',email).first();
 if(action==='register'){
  if(a)throw fail('Could not create account. Try signing in.',409);
  const admin=Boolean(c.env.ADMIN_EMAIL&&email===c.env.ADMIN_EMAIL.trim().toLowerCase());
  if(admin&&(!c.env.ADMIN_SETUP_KEY||typeof body.setupKey!=='string'||!equal(await hash(body.setupKey),await hash(c.env.ADMIN_SETUP_KEY))))throw fail('A valid setup key is required for this account.',403);
  const salt=random(), id=crypto.randomUUID(), role=admin?'admin':'member';
  const created=await query(c,'INSERT OR IGNORE INTO accounts(id,email,digest,salt,role) VALUES(?,?,?,?,?)',id,email,await digest(body.password,salt),salt,role).run();
  if(!created.meta.changes)throw fail('Could not create account. Try signing in.',409);a={id};
 }else{const test=await digest(body.password,a?.salt||'unavailable');if(!a||!equal(test,a.digest))throw fail('Incorrect email or password.',401);}
 const cookie=random(), expiry=7*DAY;
 await c.env.DB.batch([query(c,'DELETE FROM sessions WHERE expires<=?',Date.now()),query(c,'INSERT INTO sessions VALUES (?,?,?)',await hash(cookie),a.id,Date.now()+expiry)]);
 setCookie(c,'verdant',cookie,{path:'/',httpOnly:true,sameSite:'Strict',secure:new URL(c.req.url).protocol==='https:',maxAge:expiry/1000});return c.json({ok:true});
});
const requireAccount=async(c,next)=>{if(!c.get('account'))throw fail('Sign in to access this workspace.',401);await next();};
app.use('/api/market',requireAccount);
app.use('/api/chain',requireAccount);
app.use('/api/work/*',requireAccount);
app.get('/api/market',c=>c.json({watch}));
app.get('/api/chain',async c=>{
 const symbol=c.req.query('symbol')||'SPY', expiry=c.req.query('expiry');ok(validSymbol(symbol)&&(!expiry||validDate(expiry)),'Invalid symbol or expiration.');
 try{return c.json(await market.chain(c.req.query('mode')!=='demo'?c.env.TRADIER_TOKEN:null,symbol,expiry));}catch(e){throw fail(e.message,503);}
});
app.get('/api/work/trades',async c=>{
 const {results}=await query(c,`SELECT t.id,t.effective,t.recorded,t.payload,e.effective as exit_at,e.recorded as exit_recorded,e.payload as exit_payload FROM trades t LEFT JOIN exits e ON e.trade=t.id WHERE t.account=? ORDER BY t.effective DESC,t.id`,uid(c)).all();
 return c.json({trades:results.map(({payload,exit_payload,exit_at,exit_recorded,...t})=>({...JSON.parse(payload),...t,exit:exit_payload?{...JSON.parse(exit_payload),effective:exit_at,recorded:exit_recorded}:null}))});
});
function tradeInput(b){
 ok(validSymbol(b.symbol)&&['Stock','Options'].includes(b.type)&&str(b.strategy,80),'Invalid instrument or strategy.');
 ok(num(b.qty,1,1e6)&&Number.isInteger(b.qty)&&num(b.fee,0,100000),'Invalid size or fees.');
 ok(Array.isArray(b.entries)&&b.entries.length>0&&b.entries.length<=3&&b.entries.every(e=>['PAM','Technical','Custom'].includes(e?.kind)&&str(e.name,120))&&new Set(b.entries.map(e=>e.kind)).size===b.entries.length,'Select a named entry strategy.');
 ok(Array.isArray(b.legs)&&b.legs.length&&b.legs.length<=12&&b.legs.every(l=>['S','P','C'].includes(l?.right)&&Number.isInteger(l.qty)&&l.qty!==0&&Math.abs(l.qty)<=100&&num(l.premium,0,1e6)&&(l.right==='S'?[1,100].includes(l.multiplier):l.multiplier===100&&num(l.strike,.001,1e6)&&validDate(l.expiry))),'Invalid or unpriced legs.');
 ok(b.type==='Stock'?b.legs.length===1&&b.legs[0].right==='S'&&b.legs[0].multiplier===1&&Math.abs(b.legs[0].qty)===1&&b.legs[0].premium>0:Object.hasOwn(presets,b.strategy)&&b.legs.some(l=>l.right!=='S'),'Invalid leg combination.');
 return {symbol:b.symbol,type:b.type,strategy:b.strategy,qty:b.qty,fee:b.fee,entries:b.entries,legs:b.legs,category:String(b.category??'').slice(0,100),tags:String(b.tags??'').slice(0,300),notes:String(b.notes??'').slice(0,4000),source:String(b.source??'Manual').slice(0,120),spot:num(b.spot,.001,1e6)?b.spot:null,risk:num(b.risk,0,1e10)?b.risk:null,stop:num(b.stop,0,1e6)?b.stop:null,target:num(b.target,0,1e6)?b.target:null,context:b.context&&typeof b.context==='object'?b.context:null};
}
function effectiveTime(value){ok(typeof value==='string'&&Number.isFinite(Date.parse(value))&&Date.parse(value)<=Date.now(),'Enter a valid past time.');return new Date(value).toISOString();}
app.post('/api/work/trades',async c=>{
 const b=await json(c),t=tradeInput(b),recorded=now(),id=crypto.randomUUID(),actor=c.get('account');let effective=recorded;
 if(b.effective){if(actor.role!=='admin')throw fail('Only administrators can backdate manual entries.',403);ok(str(b.reason,500),'Enter an audit reason.');effective=effectiveTime(b.effective);}
 ok(t.legs.every(l=>l.right==='S'||l.expiry>=effective.slice(0,10)),'A leg expires before this entry.');
 t.entrySnapshot=await manualSnapshot(c,t,b,effective,recorded);
 const sql=[query(c,'INSERT INTO trades VALUES (?,?,?,?,?)',id,actor.id,effective,recorded,JSON.stringify(t))];
 if(b.effective)sql.push(query(c,'INSERT INTO audit VALUES (?,?,?,?,?,?,?,?)',crypto.randomUUID(),actor.id,id,actor.id,'Backdated open',recorded,b.reason,JSON.stringify({effective,...t})));
 await c.env.DB.batch(sql);return c.json({id},201);
});
app.post('/api/work/trades/:id/close',async c=>{
 const b=await json(c),id=c.req.param('id'),actor=c.get('account');const row=await query(c,'SELECT effective,payload FROM trades WHERE id=? AND account=?',id,actor.id).first();if(!row)throw fail('Trade not found.',404);
 ok(num(b.value,-1e8,1e8)&&num(b.fee,0,100000),'Enter a valid closing value and fees.');
 const trade=JSON.parse(row.payload);ok(trade.type!=='Stock'||(trade.legs[0].qty===1?b.value>=0:b.value<=0),'Stock closing value must use the position sign.');
 const recorded=now();let effective=recorded;
 if(b.effective){if(actor.role!=='admin')throw fail('Only administrators can backdate manual exits.',403);ok(str(b.reason,500),'Enter an audit reason.');effective=effectiveTime(b.effective);}
 ok(effective>=row.effective,'Exit cannot precede the entry.');
 const payload=JSON.stringify({value:b.value,fee:b.fee,notes:String(b.notes??'').slice(0,2000)});
 const statements=[query(c,'INSERT OR IGNORE INTO exits VALUES (?,?,?,?)',id,effective,recorded,payload)];
 if(b.effective)statements.push(query(c,'INSERT INTO audit SELECT ?,?,?,?,?,?,?,? WHERE changes()=1',crypto.randomUUID(),actor.id,id,actor.id,'Backdated close',recorded,b.reason,JSON.stringify({effective,...JSON.parse(payload)})));
 const [r]=await c.env.DB.batch(statements);if(!r.meta.changes)throw fail('Trade is already closed.',409);return c.json({ok:true});
});
app.get('/api/work/audit',async c=>{if(c.get('account').role!=='admin')throw fail('Administrator access required.',403);return c.json({audit:(await query(c,'SELECT * FROM audit WHERE account=? ORDER BY recorded DESC',uid(c)).all()).results});});
app.put('/api/work/settings',async c=>{
 const b=await json(c);ok(num(b.equity,1,1e9)&&num(b.risk,.01,100)&&num(b.allocation,.01,100)&&num(b.width,.01,10000)&&num(b.fee,0,1000),'Invalid workspace defaults.');
 const accent=b.accent??JSON.parse(c.get('account').settings).accent??'green';
 ok(typeof accent==='string'&&Object.hasOwn(accents,accent),'Choose a supported accent color.');
 const settings={accent,equity:b.equity,risk:b.risk,allocation:b.allocation,width:b.width,fee:b.fee,target:num(b.target,.01,1e6)?b.target:null};
 await query(c,'UPDATE accounts SET settings=? WHERE id=?',JSON.stringify(settings),uid(c)).run();return c.json({settings});
});
app.get('/api/work/plans',async c=>c.json({plans:(await query(c,'SELECT * FROM plans WHERE account=? ORDER BY created DESC',uid(c)).all()).results.map(({payload,account,...r})=>({...JSON.parse(payload),...r}))}));
app.post('/api/work/plans',async c=>{
 const b=await json(c),id=crypto.randomUUID();ok(validSymbol(b.symbol)&&['long','short'].includes(b.side)&&validDate(b.from)&&b.from<=dayNY()&&[b.entry,b.stop,b.target].every(n=>num(n,.01,1e6)),'Enter valid plan levels and start date.');
 ok(b.side==='long'?b.stop<b.entry&&b.entry<b.target:b.target<b.entry&&b.entry<b.stop,'Stop, entry and target must be ordered for the position side.');
 const settings={equity:50000,risk:1,allocation:20,fee:0,...JSON.parse(c.get('account').settings)};
 const equity=b.equity??settings.equity,risk=b.risk??settings.risk,allocation=b.allocation??settings.allocation,fee=b.fee??settings.fee;
 ok(num(equity,1,1e9)&&num(risk,.01,100)&&num(allocation,.01,100)&&num(fee,0,1000),'Invalid plan sizing.');
 const qty=b.qty??sizeTrade({equity,risk,unitRisk:Math.abs(b.entry-b.stop),fee:fee*2,cap:equity*allocation/100,reserve:b.entry});ok(num(qty,1,1e6)&&Number.isInteger(qty),'Plan sizes to zero. Adjust risk, allocation or override size.');
 const p={symbol:b.symbol,side:b.side,from:b.from,entry:b.entry,stop:b.stop,target:b.target,qty,fee,equity,risk,allocation,enabled:b.enabled===true};
 await query(c,'INSERT INTO plans(id,account,created,payload) VALUES(?,?,?,?)',id,uid(c),now(),JSON.stringify(p)).run();return c.json({id},201);
});
app.post('/api/work/plans/:id/run',async c=>{
 const b=await json(c),id=c.req.param('id'),account=uid(c),row=await query(c,'SELECT * FROM plans WHERE account=? AND id=?',account,id).first();if(!row)throw fail('Plan not found.',404);
 const p=JSON.parse(row.payload), today=dayNY(), recorded=now();let rows=b.bars;
 if(!rows){try{rows=await market.history(c.env.TRADIER_TOKEN,p.symbol,p.from,today);}catch(e){throw fail(e.message,503);}}
 ok(Array.isArray(rows)&&rows.length<=2500,'Supply up to 2,500 daily bars.');
 const bars=rows.filter(r=>r&&validDate(r.date)&&r.date<today&&![0,6].includes(new Date(r.date+'T00:00:00Z').getUTCDay()));
 ok(bars.length&&new Set(bars.map(r=>r.date)).size===bars.length,'Provide completed weekday bars with unique dates.');
 const existing=row.trade?await query(c,'SELECT effective,payload FROM trades WHERE account=? AND id=?',account,row.trade).first():null;
 const existingExit=row.trade?await query(c,'SELECT trade FROM exits WHERE trade=?',row.trade).first():null;
 if(existingExit)return c.json({applied:false,note:'Plan already completed.'});
 const tradeId=row.trade||id, long=p.side==='long';
 const result=existing?backfill(p,[{date:existing.effective.slice(0,10),open:p.entry,close:p.entry,high:p.entry,low:p.entry},...bars.filter(x=>x.date>existing.effective.slice(0,10))]):backfill(p,bars);
 if(!result.entry||!p.enabled||b.apply!==true)return c.json({...result,applied:false,note:p.enabled?'Preview only or no trigger.':'Alert-only plan; no fills recorded.'});
 const provenance=b.bars?'Uploaded daily bars':'Tradier daily bars';
 const stamp=d=>`${d}T12:00:00.000Z`;
 const batch=[];
 if(!existing){const t={symbol:p.symbol,type:'Stock',strategy:long?'Long Stock':'Short Stock',qty:p.qty,fee:p.fee,entries:[{kind:'Custom',name:'Price-level automation'}],legs:[{right:'S',qty:long?1:-1,multiplier:1,premium:result.entry.price}],category:'Automation',tags:'',notes:'Estimated session fill. Exact time unknown.',source:'Historical simulation',risk:Math.abs(p.entry-p.stop)*p.qty,stop:p.stop,target:p.target,context:{provenance,plan:p}};
  t.entrySnapshot=replaySnapshot(stamp(result.entry.date),recorded,bars,provenance);
  batch.push(query(c,'INSERT OR IGNORE INTO trades VALUES(?,?,?,?,?)',tradeId,account,stamp(result.entry.date),recorded,JSON.stringify(t)));
  batch.push(query(c,'UPDATE plans SET trade=? WHERE id=? AND account=? AND trade IS NULL',tradeId,id,account));}
 if(result.exit){const x=result.exit;batch.push(query(c,`INSERT OR IGNORE INTO exits SELECT id,?,?,? FROM trades WHERE id=? AND account=? AND effective=?`,stamp(x.date),recorded,JSON.stringify({value:x.price*(long?1:-1),fee:p.fee,notes:`${x.reason}. Estimated session fill; exact time unknown.${result.ambiguous?' Both exits touched; assumed stop first.':''}`,provenance}),tradeId,account,existing?.effective||stamp(result.entry.date)));}
 const changes=batch.length?(await c.env.DB.batch(batch)).some(r=>r.meta.changes):false;return c.json({...result,applied:changes,note:changes?'Estimated fills recorded.':'No new fills.'});
});
app.get('/api/ready',c=>c.json({ok:true,mode:'paper'}));
app.all('/api/*',c=>c.json({error:'Unknown API route.'},404));
app.get('*',c=>c.env.ASSETS.fetch(c.req.raw));
export default app;
