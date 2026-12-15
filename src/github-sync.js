// The admin-approved private repository stores workspace data, never sessions or machine secrets.
const tables={
 accounts:'id username digest salt role settings disabled legacy_login',
 installation:'id owner registration first_digest first_salt second_digest second_salt',
 account_events:'id actor workspace action recorded',
 collections:'id account kind name symbols scan_profiles',
 trades:'id account effective recorded payload portfolio',
 exits:'trade effective recorded payload',
 audit:'id account trade actor action recorded reason snapshot',
 plans:'id account created payload trade',
 chain_snapshots:'id account symbol expiry source bucket as_of captured spot details',
 snapshot_chunks:'snapshot part rows',
};
const schema=Object.entries(tables).map(([table,cols])=>[table,cols.split(' ')]);
const filename='verdant-workspace.v3.json.gz', limit=900_000, expandedLimit=12_000_000;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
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
 async function active(c,{fresh=false}={}){
  const stored=await row(c);
  if(!stored||!hexKey.test(c.env.VERDANT_MACHINE_KEY??''))throw locked('github_required',missing);
  const cipher=stored.token_ciphertext;let token;
  try{token=await tokenPlain(c,cipher);}catch{throw locked('github_required','The saved GitHub token cannot be unlocked. Ask the administrator to replace it.');}
  if(!validToken(token))throw locked('github_required',missing);
  let check=verifications.get(cipher);
  if(fresh||!check||check.expires<=Date.now()){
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
 return {row,make,active,saveStatement};
}

export function githubWorkspace({query,fail,connection}){
 const meta=c=>query(c,'SELECT * FROM workspace_sync WHERE id=1');
 const conflict=()=>fail('Another PC changed the GitHub workspace. Local changes were not overwritten.',409);
 const remoteRequest=async(config,path,method='GET',body)=>{
  try{return await githubFetch(config.token,path,method,body);}
  catch{throw fail('Could not contact GitHub. Try again when online.',502);}
 };
 const pathOf=config=>`/repos/${config.repository}/contents/${filename}`;
 async function read(config){
  const res=await remoteRequest(config,`${pathOf(config)}?ref=${encodeURIComponent(config.branch)}`);
  if(res.status===404)return null;
  if(!res.ok)throw fail('GitHub could not read the workspace.',502);
  const file=await res.json();
  if(file.type!=='file'||file.encoding!=='base64'||!shaPattern.test(file.sha??'')||typeof file.content!=='string'||file.content.length>1_300_000)throw fail('The GitHub workspace file is invalid or too large.');
  return file;
 }
 async function push(c){
  const current=await meta(c).first();
  if(current.remote_sha&&current.saved_revision===current.revision)return;
  const config=await connection.active(c,{fresh:true});
  const [result,...rows]=await c.env.DB.batch([meta(c),...schema.map(([table,cols])=>query(c,`SELECT ${cols.join(',')} FROM ${table}`))]);
  const local=result.results[0];
  if(!rows[1].results.length)return;
  if(local.repository&&local.repository!==config.repository)throw conflict();
  const file=await read(config);
  if((file?.sha??null)!==local.remote_sha)throw conflict();
  const data={version:3,tables:Object.fromEntries(schema.map(([table,cols],i)=>[table,rows[i].results.map(row=>cols.map(col=>row[col]))]))};
  let content;
  try{
   const bytes=encoder.encode(JSON.stringify(data));
   if(bytes.length>expandedLimit)throw Error('Workspace too large');
   content=toBase64(await transform(bytes,new CompressionStream('gzip'),limit));
  }catch{throw fail('The workspace exceeds the current sync size limit.',413);}
  const write=await remoteRequest(config,pathOf(config),'PUT',{branch:config.branch,content,message:'Sync Verdant workspace',...(file?{sha:file.sha}:{})});
  if(write.status===409||write.status===422)throw conflict();
  if(!write.ok)throw fail('GitHub could not save. Verify that the private repository token has Contents: Read and write.',502);
  const sha=(await write.json()).content?.sha;
  if(!shaPattern.test(sha??''))throw fail('GitHub did not confirm the saved workspace revision.',502);
  const saved=await query(c,'UPDATE workspace_sync SET repository=?,remote_sha=?,saved_revision=? WHERE id=1 AND repository IS ? AND remote_sha IS ?',config.repository,sha,local.revision,local.repository,local.remote_sha).run();
  if(!saved.meta.changes)throw conflict();
 }
 async function replace(c,config,file,local,initial=false){
  if(local.remote_sha===file.sha)return;
  if(initial){
   if(await query(c,'SELECT 1 FROM accounts LIMIT 1').first())throw conflict();
  }else if(local.saved_revision!==local.revision)throw conflict();
  if(local.repository&&local.repository!==config.repository)throw conflict();
  let data;
  try{
   const bytes=fromBase64(file.content);
   if(bytes.length>limit)throw Error('Workspace too large');
   data=JSON.parse(decoder.decode(await transform(bytes,new DecompressionStream('gzip'),expandedLimit)));
  }catch{throw fail('The GitHub workspace file could not be read.');}
  // Older v3 backups predate watchlist strategy profiles.
  if(data?.version===3&&Array.isArray(data.tables?.collections))data.tables.collections=data.tables.collections.map(row=>Array.isArray(row)&&row.length===5?[...row,'[]']:row);
  if(data?.version!==3||!schema.every(([table,cols])=>Array.isArray(data.tables?.[table])&&data.tables[table].every(row=>Array.isArray(row)&&row.length===cols.length&&row.every(x=>x===null||typeof x==='string'||typeof x==='number')))||data.tables.installation.length!==1||!data.tables.installation[0].slice(3).every(v=>typeof v==='string'&&hexKey.test(v)))throw fail('This GitHub workspace uses an unsupported format.');
  const batch=[query(c,'UPDATE workspace_sync SET revision=CASE WHEN revision=? AND remote_sha IS ? THEN revision ELSE -1 END WHERE id=1',local.revision,local.remote_sha)];
  for(const table of ['sessions','admin_challenges',...Object.keys(tables).reverse()])batch.push(query(c,`DELETE FROM ${table}`));
  for(const [table,cols] of schema){
   const select=cols.map((_,i)=>`json_extract(value,'$[${i}]')`).join(',');
   let buffer=[],size=0;
   const flush=()=>{if(buffer.length)batch.push(query(c,`INSERT INTO ${table} (${cols.join(',')}) SELECT ${select} FROM json_each(?)`,`[${buffer.join(',')}]`));buffer=[];size=0;};
   for(const row of data.tables[table]){
    const text=JSON.stringify(row),length=encoder.encode(text).length+1;
    if(length>500_000)throw fail('The workspace contains a record that is too large to sync.');
    if(size+length>500_000)flush();buffer.push(text);size+=length;
   }
   flush();
  }
  if(initial)batch.push(connection.saveStatement(c,config));
  batch.push(query(c,'UPDATE workspace_sync SET repository=?,remote_sha=?,saved_revision=revision WHERE id=1',config.repository,file.sha));
  try{await c.env.DB.batch(batch);}catch{throw conflict();}
 }
 async function pull(c){
  const config=await connection.active(c);
  const local=await meta(c).first(), file=await read(config);
  if(!file){if(local.remote_sha)throw conflict();return;}
  await replace(c,config,file,local);
 }
 async function join(c,config){
  const local=await meta(c).first(), file=await read(config);
  if(!file)throw fail('No active Verdant workspace was found. Finish setup on the first PC.',404);
  await replace(c,config,file,local,true);
 }
 async function published(c){try{await push(c);return true;}catch{c.header('X-Verdant-Sync','pending');return false;}}
 return {meta,read,push,pull,join,published};
}

export function installGithubSync(app,{query,json,fail,connection,sync,validBootstrap}){
 const localOnly=c=>{if(!localWorkspace(c))throw fail('GitHub sync is available only in the localhost app.',404);};
 const sameOrigin=c=>{if(c.req.header('origin')!==new URL(c.req.url).origin)throw fail('Open GitHub setup from this localhost app.',403);};
 const admin=c=>{localOnly(c);if(c.get('account')?.role!=='admin')throw fail('Administrator access required.',403);};
 app.get('/api/github/status',async c=>{
  admin(c);
  const [state,saved]=await Promise.all([sync.meta(c).first(),connection.row(c)]);
  return c.json({repository:saved?.repository??state.repository,configured:Boolean(saved),dirty:state.saved_revision!==state.revision});
 });
 app.post('/api/github/join',async c=>{
  localOnly(c);sameOrigin(c);
  const body=await json(c);
  if(!await validBootstrap(c,body.setupKey))throw fail('A valid installation key is required.',403);
  if(await query(c,'SELECT 1 FROM accounts LIMIT 1').first())throw fail('This PC is already configured.',409);
  await sync.join(c,await connection.make(c,body));
  return c.json({ok:true});
 });
 app.post('/api/github/connect',async c=>{
  admin(c);sameOrigin(c);
  const body=await json(c), repository=nameOf(body.repository), state=await sync.meta(c).first();
  if(state.repository&&state.repository!==repository)throw fail('Replace the token for the existing repository.',409);
  const value=await connection.make(c,body), actor=c.get('account').actor;
  const result=await query(c,`INSERT INTO github_connection(id,repository,token_ciphertext)
   SELECT 1,?,? WHERE EXISTS(SELECT 1 FROM installation WHERE owner=?)
   AND EXISTS(SELECT 1 FROM workspace_sync WHERE id=1 AND (repository IS NULL OR repository=?))
   ON CONFLICT(id) DO UPDATE SET repository=excluded.repository,token_ciphertext=excluded.token_ciphertext`,value.repository,value.cipher,actor,repository).run();
  if(!result.meta.changes)throw fail('The workspace changed. Sign in again.',409);
  return c.json({repository:value.repository,configured:true});
 });
 app.post('/api/github/sync',async c=>{
  admin(c);sameOrigin(c);await sync.push(c);return c.json({ok:true});
 });
}
