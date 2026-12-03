// Workspace data is never sent to GitHub unencrypted. Sessions and machine secrets are not portable.
const tables={
 accounts:'id username digest salt role settings disabled legacy_login',
 installation:'id owner registration first_digest first_salt second_digest second_salt',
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
export const localWorkspace=c=>String(c.env.VERDANT_LOCAL_SETUP)==='1'&&['127.0.0.1','localhost','[::1]'].includes(new URL(c.req.url).hostname);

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

export function installGithubSync(app,{query,json,fail}){
 const sync=c=>query(c,'SELECT * FROM workspace_sync WHERE id=1').first();
 const populated=c=>query(c,'SELECT 1 FROM accounts LIMIT 1').first();
 const emptyOwner=c=>query(c,`SELECT 1 AS eligible WHERE (SELECT COUNT(*) FROM accounts)=1
  AND EXISTS(SELECT 1 FROM installation WHERE id=1)
  AND NOT EXISTS(SELECT 1 FROM collections) AND NOT EXISTS(SELECT 1 FROM trades)
  AND NOT EXISTS(SELECT 1 FROM plans) AND NOT EXISTS(SELECT 1 FROM chain_snapshots)`);
 const localOnly=c=>{if(!localWorkspace(c))throw fail('GitHub backup is available only in the localhost app.',404);};
 const conflict=()=>fail('This workspace changed locally or on GitHub. Nothing was overwritten. Save from the PC with the latest edits or restore into a clean installation.',409);
 const authorize=async(c,action)=>{
  localOnly(c);
  // Initial restore is for a blank localhost database. Once accounts exist, only its owner can transfer the data.
  if(c.get('account')?.role==='admin'||action==='restore'&&!await populated(c))return;
  throw fail('Sign in as the workspace administrator first.',403);
 };
 app.get('/api/github/status',async c=>{
  await authorize(c,'restore');const row=await sync(c);
  return c.json({repository:row.repository,dirty:row.saved_revision!==row.revision,canReplace:!row.repository&&Boolean(await emptyOwner(c).first())});
 });
 app.post('/api/github/:action',async c=>{
  const action=c.req.param('action');if(!['save','restore'].includes(action))throw fail('Unknown GitHub action.',404);
  localOnly(c);
  if(c.req.header('origin')!==new URL(c.req.url).origin)throw fail('Open GitHub setup from this localhost app.',403);
  await authorize(c,action);
  const b=await json(c), name=typeof b.repository==='string'?b.repository.trim():'';
  if(!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(name)||!/^(?:github_pat_|ghp_)[A-Za-z0-9_]{10,250}$/.test(b.token??'')||!hexKey.test(b.key??''))throw fail('Enter a GitHub owner/repository, a personal access token, and the 64-character recovery key.');
  const repo=name.toLowerCase();
  const github=async(path,method='GET',body)=>{
   try{return await fetch(apiRoot+path,{method,redirect:'manual',signal:AbortSignal.timeout(15_000),headers:{authorization:`Bearer ${b.token}`,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28','user-agent':'Verdant-Trading',...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});}
   catch{throw fail('Could not contact GitHub. Try again when you are online.',502);}
  };
  const metadata=await github(`/repos/${repo}`);
  if(!metadata.ok)throw fail('GitHub could not open that repository. Check the name, token, and repository permissions.',400);
  const {private:isPrivate,default_branch:branch,full_name:fullName}=await metadata.json();
  if(isPrivate!==true||fullName?.toLowerCase()!==repo||typeof branch!=='string'||!branch||branch.length>255)throw fail('Choose your private GitHub repository, initialized with a README. The public TradingProject repo is not a backup destination.');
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
   const data={version:2,tables:Object.fromEntries(schema.map(([table,cols],i)=>[table,rows[i].results.map(row=>cols.map(col=>row[col]))]))};
   let encrypted;try{encrypted=await seal(data,b.key);}catch{throw fail('Could not encrypt the backup. The workspace may exceed the current backup size limit.',413);}
   const write=await github(path,'PUT',{branch,content:encrypted,message:'Save encrypted Verdant workspace',...(sha?{sha}:{})});
   if(write.status===409||write.status===422)throw conflict();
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
  if(data?.version!==2||!schema.every(([table,cols])=>Array.isArray(data.tables?.[table])&&data.tables[table].every(row=>Array.isArray(row)&&row.length===cols.length&&row.every(x=>x===null||typeof x==='string'||typeof x==='number')))||data.tables.installation.length!==1||!data.tables.installation[0].slice(3).every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)))throw fail('This backup uses an unsupported workspace format.');
  if(local.remote_sha===sha)return c.json({ok:true,unchanged:true});
  const batch=[query(c,'UPDATE workspace_sync SET revision=CASE WHEN revision=? THEN revision ELSE -1 END WHERE id=1',local.revision)];
  for(const table of ['sessions','admin_challenges','auth_budget',...Object.keys(tables).reverse()])batch.push(query(c,`DELETE FROM ${table}`));
  for(const [table,cols] of schema){
   const select=cols.map((_,i)=>`json_extract(value,'$[${i}]')`).join(',');
   // Pack into bounded parameters to avoid a separate D1 statement for every record.
   let buffer=[],size=0;
   const flush=()=>{if(buffer.length)batch.push(query(c,`INSERT INTO ${table} (${cols.join(',')}) SELECT ${select} FROM json_each(?)`,`[${buffer.join(',')}]`));buffer=[];size=0;};
   for(const row of data.tables[table]){
    const text=JSON.stringify(row),length=encoder.encode(text).length+1;
    if(length>500_000)throw fail('The backup contains a record that is too large to restore.');
    if(size+length>500_000)flush();buffer.push(text);size+=length;
   }
   flush();
  }
  batch.push(query(c,'UPDATE workspace_sync SET repository=?,remote_sha=?,saved_revision=revision WHERE id=1',repo,sha));
  try{await c.env.DB.batch(batch);}catch{throw fail('Restore was rolled back. The workspace changed during restore or the backup data is invalid.',409);}
  return c.json({ok:true});
 });
}
