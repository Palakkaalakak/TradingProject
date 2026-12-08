// Workspace data is never sent to GitHub unencrypted. Sessions and machine secrets are not portable.
const tables={
 accounts:'id username digest salt role settings disabled legacy_login',
 installation:'id owner registration first_digest first_salt',
 account_events:'id actor workspace action recorded',
 collections:'id account kind name symbols',
 trades:'id account effective recorded payload portfolio',
 exits:'trade effective recorded payload',
 audit:'id account trade actor action recorded reason snapshot',
 plans:'id account created payload trade',
 chain_snapshots:'id account symbol expiry source bucket as_of captured spot details',
 snapshot_chunks:'snapshot part rows',
};
const schema=Object.entries(tables).map(([table,cols])=>[table,cols.split(' ')]);
const filename='verdant-workspace.v2.enc', limit=900_000, expandedLimit=12_000_000;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const aad=encoder.encode('Verdant workspace v2');
const hexKey=/^[a-f0-9]{64}$/i, shaPattern=/^[a-f0-9]{40}$/i;
const apiRoot='https://api.github.com';
export const ownerServer=c=>String(c.env.VERDANT_LOCAL_SETUP)==='1';
export const localWorkspace=c=>ownerServer(c)&&['127.0.0.1','localhost','[::1]'].includes(new URL(c.req.url).hostname);

function toBase64(bytes){
 let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(text);
}
const fromBase64=value=>Uint8Array.from(atob(value),x=>x.charCodeAt(0));
const keyFor=hex=>crypto.subtle.importKey('raw',Uint8Array.from(hex.match(/../g),x=>parseInt(x,16)),{name:'AES-GCM'},false,['encrypt','decrypt']);
async function transform(bytes,stream,max){
 const reader=new Blob([bytes]).stream().pipeThrough(stream).getReader();
 const chunks=[];let total=0;
 for(;;){
  const {done,value}=await reader.read();if(done)break;
  total+=value.length;if(total>max){await reader.cancel();throw Error('Workspace exceeds the backup size limit.');}chunks.push(value);
 }
 const result=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;
}
async function seal(data,key){
 const plain=encoder.encode(JSON.stringify(data));
 if(plain.length>expandedLimit)throw Error('Workspace exceeds the backup size limit.');
 const zipped=await transform(plain,new CompressionStream('gzip'),limit-29);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},await keyFor(key),zipped));
 const bytes=new Uint8Array(13+encrypted.length);bytes[0]=2;bytes.set(iv,1);bytes.set(encrypted,13);
 return toBase64(bytes);
}
async function unseal(content,key){
 const bytes=fromBase64(content);
 if(bytes[0]!==2||bytes.length>limit||bytes.length<30)throw Error('Invalid backup.');
 const zipped=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(1,13),additionalData:aad},await keyFor(key),bytes.subarray(13));
 const plain=await transform(zipped,new DecompressionStream('gzip'),expandedLimit);
 return JSON.parse(decoder.decode(plain));
}

const tokenPattern=/^(?:github_pat_|ghp_)[A-Za-z0-9_]{10,250}$/;
const repoPattern=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
const nameOf=value=>typeof value==='string'&&repoPattern.test(value.trim())?value.trim().toLowerCase():null;
const validToken=value=>typeof value==='string'&&tokenPattern.test(value);
const machineAAD=encoder.encode('Verdant local GitHub token v1');
const verifications=new Map();
const validationTTL=60_000;
const missing='An administrator must connect GitHub before this workspace can be used.';
async function tokenCipher(c,token){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:machineAAD},await keyFor(c.env.VERDANT_MACHINE_KEY),encoder.encode(token)));
 const data=new Uint8Array(iv.length+encrypted.length);data.set(iv);data.set(encrypted,iv.length);return toBase64(data);
}
async function tokenPlain(c,cipher){
 const bytes=fromBase64(cipher);
 return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:machineAAD},await keyFor(c.env.VERDANT_MACHINE_KEY),bytes.slice(12)));
}
async function githubFetch(token,path,method='GET',body){
 return fetch(apiRoot+path,{method,redirect:'manual',signal:AbortSignal.timeout(12_000),headers:{authorization:`Bearer ${token}`,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28','user-agent':'Verdant-Trading',...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
}
function remember(cipher,result){
 if(verifications.size>=16)verifications.delete(verifications.keys().next().value);
 verifications.set(cipher,{expires:Date.now()+validationTTL,result});
}
export function githubConnection({query,fail}){
 const row=c=>query(c,'SELECT repository,token_ciphertext FROM github_connection WHERE id=1').first();
 const locked=(code,message)=>Object.assign(fail(message,428),{code});
 async function inspect(repository,token){
  let res;
  try{res=await githubFetch(token,`/repos/${repository}`);}catch{throw locked('github_unavailable','GitHub is unreachable. Try again when you are online.');}
  if(res.status===429||res.status>=500||(res.status===403&&res.headers.get('x-ratelimit-remaining')==='0'))throw locked('github_unavailable','GitHub verification is temporarily unavailable. Try again shortly.');
  if(!res.ok)throw locked('github_required','GitHub rejected this connection. Ask the administrator to replace the token.');
  let metadata;
  try{metadata=await res.json();}catch{throw locked('github_unavailable','GitHub returned an invalid response. Try again shortly.');}
  if(metadata.private!==true||metadata.full_name?.toLowerCase()!==repository||typeof metadata.default_branch!=='string'||!metadata.default_branch||metadata.default_branch.length>255)throw locked('github_required','Use a private GitHub repository initialized with a README.');
  // Metadata access alone does not prove the token can read repository contents.
  let contents;
  try{contents=await githubFetch(token,`/repos/${repository}/git/ref/heads/${encodeURIComponent(metadata.default_branch)}`);}catch{throw locked('github_unavailable','GitHub is unreachable. Try again when you are online.');}
  if(contents.status===429||contents.status>=500||(contents.status===403&&contents.headers.get('x-ratelimit-remaining')==='0'))throw locked('github_unavailable','GitHub verification is temporarily unavailable. Try again shortly.');
  if(!contents.ok)throw locked('github_required','GitHub could not read the default branch. Check token Contents access and initialize the repository.');
  await contents.body?.cancel();
  return metadata.default_branch;
 }
 async function verify(body){
  const repository=nameOf(body.repository),token=typeof body.token==='string'?body.token.trim():null;
  if(!repository||!validToken(token))throw fail('Enter a GitHub owner/repository and a valid personal access token.');
  return {repository,token,branch:await inspect(repository,token)};
 }
 async function make(c,body){
  if(!hexKey.test(c.env.VERDANT_MACHINE_KEY??''))throw fail('Restart Verdant using Start Trading.bat to enable local token storage.',503);
  const {repository,token,branch}=await verify(body),cipher=await tokenCipher(c,token);
  remember(cipher,{branch});
  return {repository,cipher,token,branch};
 }
 async function active(c){
  const stored=await row(c);
  if(!stored||!hexKey.test(c.env.VERDANT_MACHINE_KEY??''))throw locked('github_required',missing);
  const cipher=stored.token_ciphertext;let token;
  try{token=await tokenPlain(c,cipher);}catch{throw locked('github_required','The saved GitHub token cannot be unlocked. Ask the administrator to replace it.');}
  if(!validToken(token))throw locked('github_required',missing);
  let check=verifications.get(cipher);
  if(!check||check.expires<=Date.now()){
   // Cache only settled values: Worker I/O promises are scoped to their request.
   const result=await inspect(stored.repository,token).then(branch=>({branch}),error=>({error}));
   remember(cipher,result);check=verifications.get(cipher);
  }
  const {branch,error}=check.result;
  if(error)throw error;
  return {repository:stored.repository,token,branch,cipher};
 }
 const saveStatement=(c,value,owner=null)=>query(c,`INSERT INTO github_connection(id,repository,token_ciphertext)
  SELECT 1,?,? WHERE (? IS NULL OR EXISTS(SELECT 1 FROM installation WHERE owner=?))
  ON CONFLICT(id) DO UPDATE SET repository=excluded.repository,token_ciphertext=excluded.token_ciphertext`,value.repository,value.cipher,owner,owner);
 return {row,verify,make,active,saveStatement,locked};
}

export function installGithubSync(app,{query,json,fail,connection,bootstrapAllowed,validBootstrap}){
 const sync=c=>query(c,'SELECT * FROM workspace_sync WHERE id=1').first();
 const sameOrigin=c=>{if(c.req.header('origin')!==new URL(c.req.url).origin)throw fail('Open GitHub setup from this workspace.',403);};
 const populated=c=>query(c,'SELECT 1 FROM accounts LIMIT 1').first();
 const emptyOwner=c=>query(c,`SELECT 1 AS eligible WHERE (SELECT COUNT(*) FROM accounts)=1
  AND EXISTS(SELECT 1 FROM installation WHERE id=1)
  AND NOT EXISTS(SELECT 1 FROM collections) AND NOT EXISTS(SELECT 1 FROM trades)
  AND NOT EXISTS(SELECT 1 FROM plans) AND NOT EXISTS(SELECT 1 FROM chain_snapshots)`);
 const localOnly=c=>{if(!localWorkspace(c))throw fail('GitHub backup is available only in the localhost app.',404);};
 const conflict=()=>fail('This workspace changed locally or on GitHub. Nothing was overwritten. Save from the PC with the latest edits or restore into a clean installation.',409);
 const authorize=async(c,action)=>{
  // Hosted import is bootstrap-only. Ongoing backup and restore remain localhost-only.
  if(action==='restore'&&bootstrapAllowed(c)&&!await populated(c))return;
  localOnly(c);
  if(c.get('account')?.role==='admin')return;
  throw fail('Sign in as the workspace administrator first.',403);
 };
 app.get('/api/github/status',async c=>{
  await authorize(c,'restore');const [state,saved]=await Promise.all([sync(c),connection.row(c)]);
  return c.json({repository:saved?.repository??state.repository,configured:Boolean(saved),dirty:state.saved_revision!==state.revision,canReplace:!state.repository&&Boolean(await emptyOwner(c).first())});
 });
 app.post('/api/github/connect',async c=>{
  localOnly(c);sameOrigin(c);await authorize(c,'connect');
  const body=await json(c), repository=nameOf(body.repository), state=await sync(c);
  if(state.repository&&state.repository!==repository)throw fail('Replace the token for the existing backup repository. Changing backup repositories is not supported.',409);
  const value=await connection.make(c,body);
  const actor=c.get('account').actor;
  const result=await query(c,`INSERT INTO github_connection(id,repository,token_ciphertext)
   SELECT 1,?,? WHERE EXISTS(SELECT 1 FROM installation WHERE owner=?)
   AND EXISTS(SELECT 1 FROM workspace_sync WHERE id=1 AND (repository IS NULL OR repository=?))
   ON CONFLICT(id) DO UPDATE SET repository=excluded.repository,token_ciphertext=excluded.token_ciphertext`,value.repository,value.cipher,actor,repository).run();
  if(!result.meta.changes)throw conflict();
  return c.json({repository:value.repository,configured:true});
 });
 app.post('/api/github/:action',async c=>{
  const action=c.req.param('action');if(!['save','restore'].includes(action))throw fail('Unknown GitHub action.',404);
  await authorize(c,action);sameOrigin(c);
  const b=await json(c);
  if(typeof b.key!=='string'||!hexKey.test(b.key))throw fail('Enter the 64-character recovery key.');
  if(!c.get('account')&&!await validBootstrap(c,b.setupKey))throw fail('A valid installation key is required.',403);
  const onOwnerPC=localWorkspace(c);
  const usesNewToken=onOwnerPC&&action==='restore'&&!await connection.row(c);
  const config=!onOwnerPC?await connection.verify(b):usesNewToken?await connection.make(c,b):await connection.active(c);
  const {repository:repo,branch}=config;
  const github=async(path,method='GET',body)=>{
   try{return await githubFetch(config.token,path,method,body);}
   catch{throw fail('Could not contact GitHub. Try again when you are online.',502);}
  };
  const path=`/repos/${repo}/contents/${filename}`;
  const read=await github(`${path}?ref=${encodeURIComponent(branch)}`);
  if(!read.ok&&read.status!==404)throw fail('GitHub could not read the backup. Check repository Contents access.',502);
  const remote=read.ok?await read.json():null;
  if(remote&&(remote.type!=='file'||!shaPattern.test(remote.sha??'')||remote.encoding!=='base64'||typeof remote.content!=='string'||remote.content.length>1_300_000))throw fail('The GitHub backup is invalid or too large.');
  const sha=remote?.sha??null;
  if(action==='save'){
   const [meta,...rows]=await c.env.DB.batch([query(c,'SELECT * FROM workspace_sync WHERE id=1'),...schema.map(([table,cols])=>query(c,`SELECT ${cols.join(',')} FROM ${table}`))]);
   const local=meta.results[0], installation=rows[1].results[0];
   if(installation?.owner!==c.get('account').actor)throw fail('Sign in as the workspace administrator first.',403);
   if(local.repository&&local.repository!==repo||local.remote_sha!==sha)throw conflict();
   // Verify that subsequent saves do not accidentally change the recovery key.
   if(remote){try{await unseal(remote.content,b.key);}catch{throw fail('The recovery key does not unlock the existing GitHub backup.');}}
   if(sha&&local.saved_revision===local.revision)return c.json({ok:true,unchanged:true});
   // Keep v2 wire format; the last two installation fields are retired.
   const data={version:2,tables:Object.fromEntries(schema.map(([table,cols],i)=>[table,rows[i].results.map(row=>table==='installation'?[...cols.map(col=>row[col]),'','']:cols.map(col=>row[col]))]))};
   let encrypted;try{encrypted=await seal(data,b.key);}catch{throw fail('Could not encrypt the backup. The workspace may exceed the current backup size limit.',413);}
   const write=await github(path,'PUT',{branch,content:encrypted,message:'Save encrypted Verdant workspace',...(sha?{sha}:{})});
   if(write.status===409||write.status===422)throw conflict();
   if(write.status===401||write.status===403){verifications.delete(config.cipher);throw connection.locked('github_required','GitHub refused to save. Replace the token with one that has Contents: Read and write.');}
   if(!write.ok)throw fail('GitHub did not save the backup. Check that the repository is initialized and the token has Contents: Read and write.',502);
   const saved=(await write.json()).content?.sha;
   if(!shaPattern.test(saved??''))throw fail('GitHub did not confirm the backup revision. Check the repository before retrying.',502);
   const result=await query(c,'UPDATE workspace_sync SET repository=?,remote_sha=?,saved_revision=? WHERE id=1 AND repository IS ? AND remote_sha IS ?',repo,saved,local.revision,local.repository,sha).run();
   if(!result.meta.changes)throw conflict();
   return c.json({ok:true,dirty:(await sync(c)).revision!==local.revision});
  }

  if(!remote)throw fail('No Verdant backup exists there yet. Save from your original PC first.',404);
  // Capture a consistent baseline before decrypting. The revision guard also protects the write itself.
  const [meta,accounts,replaceable]=await c.env.DB.batch([query(c,'SELECT * FROM workspace_sync WHERE id=1'),query(c,'SELECT 1 FROM accounts LIMIT 1'),emptyOwner(c)]);
  const local=meta.results[0], hasAccounts=accounts.results.length>0;
  if(hasAccounts&&c.get('account')?.role!=='admin')throw fail('Sign in as the workspace administrator first.',403);
  const replace=b.replace===true&&!local.repository&&replaceable.results.length>0;
  if((local.repository&&local.repository!==repo)||(hasAccounts&&local.saved_revision!==local.revision&&!replace))throw conflict();
  let data;try{data=await unseal(remote.content,b.key);}catch{throw fail('The recovery key does not unlock this backup, or the backup is damaged.');}
  if(data?.version!==2||!schema.every(([table,cols])=>Array.isArray(data.tables?.[table])&&data.tables[table].every(row=>Array.isArray(row)&&row.length===cols.length+(table==='installation'?2:0)&&row.every(x=>x===null||typeof x==='string'||typeof x==='number')))||data.tables.installation.length!==1||!data.tables.installation[0].slice(3,5).every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)))throw fail('This backup uses an unsupported workspace format.');
  if(local.remote_sha===sha)return c.json({ok:true,unchanged:true});
  const batch=[query(c,'UPDATE workspace_sync SET revision=CASE WHEN revision=? THEN revision ELSE -1 END WHERE id=1',local.revision)];
  for(const table of ['sessions','auth_budget',...Object.keys(tables).reverse()])batch.push(query(c,`DELETE FROM ${table}`));
  for(const [table,cols] of schema){
   const select=cols.map((_,i)=>`json_extract(value,'$[${i}]')`).join(',');
   // Pack into bounded parameters to avoid a separate D1 statement for every record.
   let buffer=[],size=0;
   const flush=()=>{if(buffer.length)batch.push(query(c,`INSERT INTO ${table} (${cols.join(',')}) SELECT ${select} FROM json_each(?)`,`[${buffer.join(',')}]`));buffer=[];size=0;};
   for(const row of data.tables[table]){
    const text=JSON.stringify(row.slice(0,cols.length)),length=encoder.encode(text).length+1;
    if(length>500_000)throw fail('The backup contains a record that is too large to restore.');
    if(size+length>500_000)flush();buffer.push(text);size+=length;
   }
   flush();
  }
  if(usesNewToken)batch.push(connection.saveStatement(c,config));
  batch.push(query(c,'UPDATE workspace_sync SET repository=?,remote_sha=?,saved_revision=revision WHERE id=1',repo,sha));
  try{await c.env.DB.batch(batch);}catch{throw fail('Restore was rolled back. The workspace changed during restore or the backup data is invalid.',409);}
  return c.json({ok:true});
 });
}
