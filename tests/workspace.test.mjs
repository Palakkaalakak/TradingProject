import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import app from '../src/index.js';
const payload={symbol:'SPY',type:'Stock',strategy:'Long Stock',qty:10,fee:1,entries:[{kind:'PAM',name:'User setup'},{kind:'Technical',name:'Breakout'}],legs:[{right:'S',qty:1,multiplier:1,premium:100}]};
const migrate=(sql,file)=>sql.exec(readFileSync(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
function database({legacy=false,dualAdmin=false}={}){
 const sql=new DatabaseSync(':memory:');
 for(const file of ['0001_initial.sql','0002_workspace.sql'])migrate(sql,file);
 if(!legacy)for(const file of ['0003_usernames.sql','0004_owner_password.sql','0005_github_sync.sql','0006_dual_admin_fresh_start.sql','0007_github_connection.sql'])migrate(sql,file);
 if(!legacy&&!dualAdmin)migrate(sql,'0008_single_admin_password.sql');
 return {sql,prepare(text){const stmt=sql.prepare(text);return {bind(...args){return {first:()=>stmt.get(...args)||null,all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)}),batch:()=>/^SELECT /i.test(text)?{results:stmt.all(...args)}:{meta:stmt.run(...args)}};}};},batch(stmts){sql.exec('BEGIN');try{const results=stmts.map(s=>s.batch());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
}
const owner={username:'owner',password:'owner normal passphrase',adminPassword:'installation first passphrase',setupKey:'installation key for tests'};
const tokenOf=async r=>(await r.json()).token;
function fixture(overrides={}){
 const {base='https://test.example',setupConnection={},...bindings}=overrides;
 const env={DB:database(),BOOTSTRAP_KEY:owner.setupKey,...bindings};
 const request=(path,{method='GET',data,token,origin}={})=>app.request(base+'/api/'+path,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{}),...(origin?{Origin:origin}:{})},body:data?JSON.stringify(data):undefined},env);
 const post=(path,data,token)=>request(path,{method:'POST',data,token});
 const register=username=>post('auth/register',{username,password:'passphrase of length'});
 const setup=async()=>{const r=await post('auth/setup',{...owner,...setupConnection});assert.equal(r.status,200,await r.clone().text());return r;};
 const adminLogin=async(username=owner.username,keys=owner)=>{
  const response=await post('auth/admin',{username,password:keys.adminPassword});
  assert.equal(response.status,200,await response.clone().text());
  return tokenOf(response);
 };
 const open=async (token,username)=>tokenOf(await post('work/admin/open',{username},token));
 return {env,request,post,register,setup,adminLogin,open};
}
test('workspace and market endpoints require an active account; accents are scoped to it',async()=>{
 const {request:send,setup}=fixture();
 const request=(path,method='GET',data,token)=>send(path,{method,data,token});
 const routes=['work/trades','market','chain?symbol=SPY'];
 for(const path of routes)assert.equal((await request(path)).status,401,path);
 assert.equal((await (await request('session')).json()).user,null);
 assert.equal((await request('ready')).status,200);
 await setup();
 const register=async username=>{
  const res=await request('auth/register','POST',{username,password:'a unique test password'});
  assert.equal(res.status,200);
  return tokenOf(res);
 };
 const first=await register('appearance'),second=await register('another');
 for(const path of routes)assert.equal((await request(path,'GET',undefined,first)).status,200,path);
 const defaults={equity:50000,risk:1,allocation:20,width:5,fee:0};
 assert.equal((await request('work/settings','PUT',{...defaults,accent:'constructor'},first)).status,400);
 assert.equal((await request('work/settings','PUT',{...defaults,accent:'violet'},first)).status,200);
 assert.equal((await request('work/settings','PUT',{...defaults,width:10},first)).status,200);
 const session=async token=>(await (await request('session','GET',undefined,token)).json()).user;
 assert.equal((await session(first)).settings.accent,'violet');
 assert.deepEqual((await session(second)).settings,{});
 assert.equal((await request('auth/logout','POST',{},first)).status,200);
 assert.equal(await session(first),null);
 for(const path of routes)assert.equal((await request(path,'GET',undefined,first)).status,401,path);
});
test('auth, account partitioning, admin timestamps and exactly one exit',async()=>{
 const {request,post,register,setup,adminLogin,env}=fixture();
 await setup();const ownWorkspace=await tokenOf(await post('auth/login',owner));
 const memberUsername='member',member=await tokenOf(await register(memberUsername)),admin=await adminLogin(memberUsername);
 assert.equal((await request('work/audit',{token:ownWorkspace})).status,403);
 assert.equal((await request('work/audit',{token:member})).status,403);
 assert.equal((await request('work/trades',{method:'POST',data:payload,token:admin,origin:'https://other.example'})).status,403);
 assert.equal((await post('work/trades',{...payload,effective:'2025-01-02T16:00:00Z',reason:'Original statement'},member)).status,403);
 const opened=await post('work/trades',{...payload,effective:'2025-01-02T16:00:00Z',reason:'Original statement'},admin);assert.equal(opened.status,201);const {id}=await opened.json();
 assert.equal((await (await request('work/trades',{token:member})).json()).trades.length,1);
 assert.deepEqual((await (await request('work/trades',{token:ownWorkspace})).json()).trades,[]);
 assert.equal((await post(`work/trades/${id}/close`,{value:110,fee:1},ownWorkspace)).status,404);
 assert.equal((await post(`work/trades/${id}/close`,{value:110,fee:1,effective:'2025-01-03T16:00:00Z',reason:'Original close'},admin)).status,200);
 assert.equal((await post(`work/trades/${id}/close`,{value:112,fee:1,effective:'2025-01-04T16:00:00Z',reason:'Duplicate'},admin)).status,409);
 const {trades}=await (await request('work/trades',{token:admin})).json();assert.equal(trades[0].effective,'2025-01-02T16:00:00.000Z');assert.equal(trades[0].exit.value,110);assert.equal(trades[0].entries.length,2);assert.equal(trades[0].reason,undefined);
 assert.equal(trades[0].entrySnapshot.market.status,'not-captured-for-backdated-entry');assert.equal(trades[0].entrySnapshot.timeNY,'11:00:00');assert.ok(trades[0].exit.recorded>trades[0].exit.effective);
 const {audit}=await (await request('work/audit',{token:admin})).json();assert.equal(audit.length,2);assert.ok(audit.every(a=>a.actor!==a.account&&a.trade===id));
 assert.equal(env.DB.sql.prepare('SELECT username FROM accounts WHERE id=?').get(audit[0].actor).username,owner.username);
 assert.equal(audit[0].actor_username,owner.username);
 assert.equal((await post('auth/logout',{},admin)).status,200);assert.equal((await request('work/trades',{token:admin})).status,401);
});
test('historical stock plan supports preview, next-run exit, and deduplication',async()=>{
 const {setup,register,request}=fixture();await setup();const token=await tokenOf(await register('plan'));
 const send=(path,data)=>request('work/'+path,{method:data?'POST':'GET',token,data});
 const response=await send('plans',{symbol:'SPY',side:'long',from:'2025-01-01',entry:100,stop:95,target:108,enabled:true});assert.equal(response.status,201);const {id}=await response.json();
 const prior={date:'2024-12-31',open:104,high:106,low:103,close:105,volume:1234};
 const entry={date:'2025-01-02',open:99,high:105,low:96,close:103},exit={date:'2025-01-03',open:104,high:109,low:101,close:108};
 const run=async(bars,apply)=>{const r=await send(`plans/${id}/run`,{bars,apply});assert.equal(r.status,200);return r.json();};
 assert.equal((await run([entry],false)).applied,false);assert.equal((await run([entry,prior],true)).applied,true);assert.equal((await run([exit],true)).applied,true);assert.equal((await run([entry,exit],true)).applied,false);
 const {trades}=await (await send('trades')).json();assert.equal(trades.length,1);assert.equal(trades[0].legs[0].premium,99);assert.equal(trades[0].exit.value,108);assert.equal(trades[0].source,'Historical simulation');
 assert.equal(trades[0].entrySnapshot.timeNY,null);
 assert.deepEqual(trades[0].entrySnapshot.market,{status:'prior-session',source:'Uploaded daily bars',priorSession:prior});
});
test('trade snapshots stay attached after closing; a provider failure does not block logging',async t=>{
 const provider=t.mock.method(globalThis,'fetch',async()=>Response.json({}, {status:503}));
 const {setup,register,request}=fixture({TRADIER_TOKEN:'mock'});await setup();
 const token=await tokenOf(await register('snapshot'));
 const send=(path,data)=>request('work/'+path,{method:data?'POST':'GET',token,data});
 const open=await send('trades',{...payload,snapshotMode:'demo',entryLabels:{sector:'  Technology ',conditions:' Gap up, Volume  Surge, GAP UP '},entrySnapshot:{version:99}});
 assert.equal(open.status,201);const {id}=await open.json();assert.equal(provider.mock.callCount(),0);
 const list=async()=>(await (await send('trades')).json()).trades;
 const [trade]=await list();const snapshot=trade.entrySnapshot;
 assert.equal(snapshot.version,1);assert.equal(snapshot.effective,trade.effective);
 assert.equal(snapshot.company.name,'SPDR S&P 500 ETF');assert.equal(snapshot.market.status,'simulated');
 assert.deepEqual(snapshot.labels,{sector:'Technology',industry:null,catalyst:null,conditions:['gap up','volume surge']});
 assert.equal((await send(`trades/${id}/close`,{value:105,fee:1})).status,200);
 assert.deepEqual((await list())[0].entrySnapshot,snapshot);
 const unavailable=await send('trades',{...payload,symbol:'XYZ'});assert.equal(unavailable.status,201);
 const failed=(await list()).find(x=>x.symbol==='XYZ');assert.equal(failed.entrySnapshot.market.status,'provider-unavailable');
 assert.equal(provider.mock.callCount(),1);
});

test('setup is operator-only and transactional; sessions are never sent as cookies',async()=>{
 const {env,request,post,register}=fixture();
 assert.equal((await fixture({BOOTSTRAP_KEY:undefined}).post('auth/setup',owner)).status,403);
 assert.equal((await register('before')).status,403);
 assert.equal((await post('auth/setup',{...owner,setupKey:'invalid'})).status,403);
 const results=await Promise.all([post('auth/setup',owner),post('auth/setup',{...owner,username:'other'})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM accounts').get().n,1);
 const success=results.find(r=>r.ok);
 assert.equal(success.headers.get('set-cookie'),null);
 assert.equal(success.headers.get('cache-control'),'no-store');
 assert.equal((await success.json()).token,undefined);
 const {username}=env.DB.sql.prepare('SELECT username FROM accounts').get();
 const token=await tokenOf(await post('auth/login',{...owner,username}));
 assert.equal((await (await request('session')).json()).user,null);
 assert.equal((await (await request('session',{token})).json()).user.role,'member');
 env.DB.sql.exec('UPDATE sessions SET expires=0');
 assert.equal((await request('work/admin',{token})).status,401);
});

test('operator reset deletes all accounts, admin setup and trades, then allows fresh initialization',async()=>{
 const {env,request,post,register,setup,adminLogin}=fixture();
 await setup();const oldAdmin=await adminLogin(), member=await tokenOf(await register('member'));
 assert.equal((await post('work/trades',payload,member)).status,201);
 env.DB.sql.exec(readFileSync(new URL('../tools/reset-access.sql',import.meta.url),'utf8'));
 for(const token of [oldAdmin,member])assert.equal((await request('work/trades',{token})).status,401);
 assert.equal((await (await request('session')).json()).setup,true);
 assert.equal((await post('auth/login',owner)).status,401);
 assert.equal((await register('other')).status,403);
 for(const table of ['accounts','installation','trades','sessions','admin_signins'])assert.equal(env.DB.sql.prepare(`SELECT count(*) n FROM ${table}`).get().n,0);
 assert.equal((await post('auth/setup',{...owner,password:'a new owner passphrase'})).status,200);
 assert.equal((await register('member')).status,200);
});

test('clients share one installation and public signup only creates a member',async t=>{
 const {machine,credentials}=githubFixture(t);
 const host=machine(), bindings={DB:host.env.DB,VERDANT_LOCAL_SETUP:'1',VERDANT_MACHINE_KEY:host.env.VERDANT_MACHINE_KEY};
 const client=fixture({...bindings,base:'https://workspace.example'}), another=fixture({...bindings,base:'https://workspace.example'});
 const status=async f=>(await f.request('session')).json();
 assert.equal((await status(client)).setupAllowed,false);
 assert.equal((await status(client)).restoreAllowed,false);
 assert.equal((await client.post('auth/setup',{...owner,...credentials})).status,403);
 const withoutSetup=fixture({...bindings,base:'http://127.0.0.1:3000',BOOTSTRAP_KEY:undefined});
 assert.equal((await status(withoutSetup)).setupAllowed,false);
 assert.equal((await withoutSetup.post('auth/setup',{...owner,...credentials})).status,403);
 await host.setup();
 assert.equal((await status(client)).registration,true);
 assert.equal((await status(host)).setupAllowed,false);
 assert.equal((await client.post('auth/setup',{...owner,...credentials})).status,409);
 const signup=await client.post('auth/register',{username:'target',password:'normal user passphrase',role:'admin',adminPassword:'ignored extra field'});
 assert.equal(signup.status,200);
 const member=await tokenOf(signup);
 assert.equal((await (await client.request('session',{token:member})).json()).user.role,'member');
 assert.equal((await client.request('work/admin',{token:member})).status,403);
 assert.equal((await another.post('auth/login',{username:'target',password:'normal user passphrase'})).status,200);
 assert.equal((await another.post('auth/login',{username:'target',password:owner.adminPassword})).status,401);
 assert.equal((await another.post('auth/admin',{username:'target',password:'normal user passphrase'})).status,401);
 assert.equal((await another.post('auth/admin',{username:'missing',password:owner.adminPassword})).status,401);
 const admin=await another.adminLogin('TARGET');
 const {user}=await (await another.request('session',{token:admin})).json();
 assert.deepEqual([user.role,user.username,user.actor],['admin','target','owner']);
 assert.equal(host.env.DB.sql.prepare('SELECT count(*) n FROM installation').get().n,1);
});

test('the upgrade keeps the existing admin password, accounts, trades and backup revision',async()=>{
 const seeded=fixture();await seeded.setup();
 const DB=database({dualAdmin:true}), {request,post,adminLogin}=fixture({DB,BOOTSTRAP_KEY:undefined});
 const account=seeded.env.DB.sql.prepare('SELECT id,username,digest,salt FROM accounts').get();
 const credential=seeded.env.DB.sql.prepare('SELECT first_digest,first_salt FROM installation').get();
 DB.sql.prepare("INSERT INTO accounts(id,username,digest,salt,role) VALUES (?,?,?,?,'member')").run(...Object.values(account));
 DB.sql.prepare('INSERT INTO installation(id,owner,first_digest,first_salt,second_digest,second_salt) VALUES (1,?,?,?,?,?)').run(account.id,...Object.values(credential),'old digest','old salt');
 const stamp=new Date().toISOString();
 DB.sql.prepare('INSERT INTO trades(id,account,effective,recorded,payload) VALUES (?,?,?,?,?)').run('retained',account.id,stamp,stamp,JSON.stringify(payload));
 DB.sql.exec('UPDATE workspace_sync SET saved_revision=revision');
 migrate(DB.sql,'0008_single_admin_password.sql');
 assert.equal(DB.sql.prepare('SELECT revision=saved_revision AS clean FROM workspace_sync').get().clean,1);
 assert.equal((await (await request('session')).json()).setup,false);
 assert.equal((await post('auth/admin',{username:owner.username,password:'installation second passphrase'})).status,401);
 assert.equal((await post('auth/verify',{})).status,404);
 const admin=await adminLogin();
 const {trades}=await (await request('work/trades',{token:admin})).json();
 assert.equal(trades[0].id,'retained');
});

test('launcher opens a shared HTTPS URL and never defaults to the owner server',()=>{
 const env={...process.env,VERDANT_WORKSPACE_URL:''};
 const launch=(...args)=>spawnSync(process.execPath,['tools/launch.mjs','--no-browser',...args],{env,encoding:'utf8',timeout:5000});
 const remote=launch('--workspace-url=https://workspace.example/');assert.equal(remote.status,0);
 assert.match(remote.stdout,/Open the shared Verdant workspace at https:\/\/workspace\.example\//);
 assert.equal(launch('--workspace-url=http://workspace.example/').status,1);
 assert.match(launch('--setup-admin').stderr,/requires --owner-server/);
 assert.match(readFileSync(new URL('../Update Trading.bat',import.meta.url),'utf8'),/call "Start Trading\.bat" %\*/);
});

test('unconfigured startup offers browser entry and only opens a shared HTTPS link', {timeout:8000}, async t=>{
 const child=spawn(process.execPath,['tools/launch.mjs','--no-browser'],{env:{...process.env,VERDANT_WORKSPACE_URL:''},stdio:['ignore','pipe','inherit']});
 t.after(()=>child.kill());
 const exited=once(child,'exit');
 const [output]=await once(child.stdout,'data',{signal:AbortSignal.timeout(3000)});
 const origin=output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert.ok(origin);
 const entry=await fetch(origin);assert.equal(entry.status,200);
 assert.match(await entry.text(),/Open your trading workspace/);
 const submit=(url,source=origin)=>fetch(origin,{method:'POST',headers:{Origin:source},body:new URLSearchParams({url}),redirect:'manual'});
 assert.equal((await submit('https://workspace.example/','https://other.example')).status,403);
 assert.equal((await submit('https://user:password@workspace.example/')).status,400);
 assert.equal((await submit('http://workspace.example/')).status,400);
 const opened=await submit('https://workspace.example/trading');
 assert.equal(opened.status,303);assert.equal(opened.headers.get('location'),'https://workspace.example/trading');
 assert.deepEqual(await exited,[0,null]);
});

test('new accounts require a unique case-insensitive username, not an email',async()=>{
 const {env,post,register,request}=fixture();
 assert.equal((await post('auth/setup',{...owner,username:'owner@example.test'})).status,400);
 const setup=await post('auth/setup',{...owner,username:'  Owner  '});
 assert.equal(setup.status,200);
 assert.equal((await (await request('session',{token:await tokenOf(await post('auth/login',owner))})).json()).user.username,'owner');
 for(const name of ['ab','with spaces','_initial','user@example.test','u'.repeat(49)])assert.equal((await register(name)).status,400,name);
 assert.equal((await register(' Member.one-2_test ')).status,200);
 assert.equal((await register('MEMBER.ONE-2_TEST')).status,409);
 assert.equal((await post('auth/login',{username:' MEMBER.ONE-2_TEST ',password:'passphrase of length'})).status,200);
 assert.equal(env.DB.sql.prepare('SELECT count(legacy_login) n FROM accounts').get().n,0);
});

test('migration wipes a populated old workspace, detaches GitHub and returns to first-run setup',async()=>{
 const DB=database({legacy:true});
 const {request,post}=fixture({DB});
 const stamp=new Date().toISOString();
 DB.sql.prepare("INSERT INTO accounts(id,email,digest,salt,role) VALUES (?,?,?,?,'admin')").run('old-owner','owner@example.test','old-digest','old-salt');
 DB.sql.prepare('INSERT INTO trades(id,account,effective,recorded,payload) VALUES (?,?,?,?,?)').run('old-trade','old-owner',stamp,stamp,JSON.stringify(payload));
 DB.sql.prepare('INSERT INTO installation(id,owner,second_digest,second_salt) VALUES (1,?,?,?)').run('old-owner','old-second-digest','old-second-salt');
 for(const file of ['0003_usernames.sql','0004_owner_password.sql','0005_github_sync.sql'])migrate(DB.sql,file);
 DB.sql.exec("INSERT INTO sessions(hash,account,expires) VALUES ('old-session','old-owner',9999999999999); UPDATE workspace_sync SET repository='test/old',remote_sha='old',saved_revision=revision");
 migrate(DB.sql,'0006_dual_admin_fresh_start.sql');
 assert.deepEqual(DB.sql.prepare('PRAGMA foreign_key_check').all(),[]);
 for(const table of ['accounts','installation','trades','sessions'])assert.equal(DB.sql.prepare(`SELECT count(*) n FROM ${table}`).get().n,0);
 assert.deepEqual({...DB.sql.prepare('SELECT repository,remote_sha,saved_revision FROM workspace_sync').get()},{repository:null,remote_sha:null,saved_revision:null});
 migrate(DB.sql,'0007_github_connection.sql');
 migrate(DB.sql,'0008_single_admin_password.sql');
 assert.equal((await (await request('session')).json()).setup,true);
 assert.equal((await post('auth/setup',owner)).status,200);
});

test('registration pause and account controls revoke access without modifying trade records',async()=>{
 const {request,post,register,setup,adminLogin}=fixture();await setup();
 const username='member',password='passphrase of length',member=await tokenOf(await register(username));
 const admin=await adminLogin();
 assert.equal((await post('work/admin/registration',{enabled:false},member)).status,403);
 assert.equal((await post('work/admin/registration',{enabled:false},admin)).status,200);
 assert.equal((await register('another')).status,403);
 assert.equal((await post('auth/login',{username,password})).status,200);
 assert.equal((await post('work/trades',payload,member)).status,201);
 assert.equal((await post('work/admin/disable',{username},admin)).status,200);
 assert.equal((await request('work/trades',{token:member})).status,401);
 assert.equal((await post('auth/login',{username,password})).status,401);
 assert.equal((await post('work/admin/enable',{username},admin)).status,200);
 assert.equal((await post('work/admin/reset',{username,password:'a replacement passphrase'},admin)).status,200);
 assert.equal((await post('auth/login',{username,password})).status,401);
 const updated=await tokenOf(await post('auth/login',{username,password:'a replacement passphrase'}));
 assert.equal((await (await request('work/trades',{token:updated})).json()).trades.length,1);
 assert.equal((await request('work/admin',{token:updated})).status,403);
 const selected=await tokenOf(await post('work/admin/open',{username},admin));
 assert.equal((await (await request('session',{token:selected})).json()).user.actor,owner.username);
 assert.equal((await request('work/admin',{token:admin})).status,401);
});

test('collections isolate portfolios, and archived chains retain contracts, origin and bounded pagination',async t=>{
 const {request,post,register,setup,env}=fixture();await setup();
 const member=await tokenOf(await register('member')),other=await tokenOf(await register('other'));
 const newPortfolio=await post('work/collections',{name:'Test',kind:'portfolio'},member);
 assert.equal(newPortfolio.status,201);const {id:portfolio}=await newPortfolio.json();
 assert.equal((await post('work/collections',{name:'test',kind:'portfolio'},member)).status,409);
 assert.equal((await request(`work/collections/${portfolio}`,{method:'PUT',data:{name:'Unauthorized'},token:other})).status,404);
 assert.equal((await post('work/trades',{...payload,portfolio},other)).status,404);
 assert.equal((await request(`work/collections/${portfolio}`,{method:'PUT',data:{name:'Renamed'},token:member})).status,200);
 assert.equal((await post('work/trades',{...payload,portfolio},member)).status,201);
 assert.equal((await (await request('work/trades',{token:member})).json()).trades[0].portfolio,portfolio);
 const watch=await post('work/collections',{name:'Candidates',kind:'watchlist',symbols:['SPY','SPY','QQQ']},member);
 assert.equal(watch.status,201);
 assert.deepEqual((await (await request('work/collections',{token:member})).json()).collections[1].symbols,['SPY','QQQ']);
 // Keep the model clock stable between the two independently generated chains.
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const chain=await (await request('chain?symbol=SPY',{token:member})).json(), input={symbol:'SPY',expiry:chain.expiry,mode:'demo'};
 const saved=await post('work/snapshots',input,member);assert.equal(saved.status,201);const {id}=await saved.json();
 assert.deepEqual(await (await post('work/snapshots',input,member)).json(),{id,duplicate:true});
 assert.equal((await request(`work/snapshots/${id}`,{token:other})).status,404);
 const {snapshot}=await (await request(`work/snapshots/${id}`,{token:member})).json();
 assert.equal(snapshot.source,'Simulated');assert.deepEqual(snapshot.rows,chain.rows);
 const {snapshots}=await (await request('work/snapshots?symbol=SPY',{token:member})).json();assert.equal(snapshots[0].id,id);
 assert.deepEqual((await (await request(`work/snapshots?before=${snapshots[0].captured}&cursor=${id}`,{token:member})).json()).snapshots,[]);
 assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM chain_snapshots').get().n,1);
 const scan=await post('work/scan',{symbol:'SPY',kind:'both',mode:'demo'},member);assert.equal(scan.status,200);
 const data=await scan.json();assert.ok(data.price.error);assert.equal(data.options.source,'Simulated');assert.deepEqual(data.options.candidates,[]);
});

function githubFixture(t,{isPrivate=true}={}){
 let file=null, puts=0, beforeWrite=null;
 const revoked=new Set();
 const repo='operator/private-workspace';
 const credentials={repository:repo,token:'github_pat_'+'x'.repeat(30),key:'9da2869a5a62d2c7056ab7ca21a438b4234e9cd39b7a980109d00abe4adc5230'};
 const base='http://127.0.0.1:3000';
 const machine=()=>fixture({base,VERDANT_LOCAL_SETUP:'1',VERDANT_MACHINE_KEY:'a'.repeat(64),setupConnection:credentials});
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  const {origin,pathname}=new URL(url);
  assert.equal(origin,'https://api.github.com');
  const token=options.headers.authorization.slice('Bearer '.length);
  if(revoked.has(token)||!/^github_pat_[xy]{30}$/.test(token))return new Response(null,{status:401});
  assert.equal(options.redirect,'manual');
  if(pathname===`/repos/${repo}`)return Response.json({full_name:repo,private:isPrivate,default_branch:'main'});
  if(pathname===`/repos/${repo}/git/ref/heads/main`)return Response.json({ref:'refs/heads/main'});
  assert.equal(pathname,`/repos/${repo}/contents/verdant-workspace.v2.enc`);
  if(options.method==='GET')return file?Response.json(file):new Response(null,{status:404});
  assert.equal(options.method,'PUT');
  const body=JSON.parse(options.body);
  assert.deepEqual(body.sha,file?.sha);assert.equal(body.branch,'main');
  if(beforeWrite)await beforeWrite();
  puts++;
  file={type:'file',encoding:'base64',sha:puts.toString(16).padStart(40,'0'),content:body.content};
  return Response.json({content:{sha:file.sha}},{status:201});
 });
 const interact=(f,action,token,data={...credentials,setupKey:owner.setupKey})=>f.request(`github/${action}`,{method:'POST',origin:base,data,token});
 return {machine,interact,credentials,revoked,file:()=>file,puts:()=>puts,onWrite:fn=>{beforeWrite=fn;}};
}

test('GitHub restores one owner, member credentials and trades onto another localhost database, never sessions',async t=>{
 const {machine,interact,file,puts,credentials}=githubFixture(t);
 const original=machine(), otherPC=machine();
 assert.equal((await (await otherPC.request('session')).json()).restoreAllowed,true);
 await original.setup();const admin=await original.adminLogin(), member=await tokenOf(await original.register('restored-member'));
 const opened=await original.post('work/trades',{...payload,notes:'Private restore test'},member);
 assert.equal(opened.status,201);const {id}=await opened.json();
 assert.equal((await original.post(`work/trades/${id}/close`,{value:112,fee:2},member)).status,200);
 assert.equal((await interact(original,'save',member)).status,403);
 assert.equal((await original.post('github/save',credentials,admin)).status,403,'origin is required');
 assert.equal((await interact(original,'save',admin)).status,200);
 assert.equal((await interact(otherPC,'restore',undefined,credentials)).status,403);
 const encrypted=Buffer.from(file().content,'base64');
 assert.equal(encrypted[0],2);assert.doesNotMatch(encrypted.toString('utf8'),/Private restore test|restored-member|passphrase/);
 assert.equal((await interact(otherPC,'restore',undefined,{...credentials,setupKey:owner.setupKey,key:'0'.repeat(64)})).status,400);
 assert.equal((await interact(otherPC,'restore')).status,200);
 assert.equal((await otherPC.request('work/trades',{token:member})).status,401);
 assert.equal((await otherPC.request('work/admin',{token:admin})).status,401);
 assert.equal((await otherPC.post('auth/setup',owner)).status,409);
 assert.equal((await interact(otherPC,'restore')).status,403);
 const remoteMember=await tokenOf(await otherPC.post('auth/login',{username:'restored-member',password:'passphrase of length'}));
 const remoteAdmin=await otherPC.adminLogin();
 assert.equal((await otherPC.request('work/admin',{token:remoteMember})).status,403);
 assert.equal((await otherPC.request('work/admin',{token:remoteAdmin})).status,200);
 const [trade]=(await (await otherPC.request('work/trades',{token:remoteMember})).json()).trades;
 assert.equal(trade.id,id);assert.equal(trade.exit.value,112);assert.equal(trade.notes,'Private restore test');
 assert.equal((await (await interact(otherPC,'save',remoteAdmin)).json()).unchanged,true);
 assert.equal(puts(),1);
 assert.deepEqual(otherPC.env.DB.sql.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('a new shared host imports existing accounts and trades without storing the GitHub token',async t=>{
 const {machine,interact,credentials}=githubFixture(t);
 const old=machine();await old.setup();const admin=await old.adminLogin();
 const oldMember=await tokenOf(await old.register('portable'));
 assert.equal((await old.post('work/trades',payload,oldMember)).status,201);
 assert.equal((await interact(old,'save',admin)).status,200);
 const hosted=fixture(), afterImport=fixture({DB:hosted.env.DB,BOOTSTRAP_KEY:undefined});
 const restore=(f,setupKey,origin='https://test.example')=>f.request('github/restore',{method:'POST',origin,data:{...credentials,setupKey}});
 assert.equal((await (await hosted.request('session')).json()).restoreAllowed,true);
 assert.equal((await restore(afterImport,owner.setupKey)).status,404);
 assert.equal((await restore(hosted,'wrong key')).status,403);
 assert.equal((await restore(hosted,owner.setupKey,'https://other.example')).status,403);
 assert.equal((await restore(hosted,owner.setupKey)).status,200);
 assert.equal((await (await hosted.request('session')).json()).restoreAllowed,false);
 assert.equal((await restore(hosted,owner.setupKey)).status,404);
 assert.equal(hosted.env.DB.sql.prepare('SELECT COUNT(*) n FROM github_connection').get().n,0);
 assert.equal((await afterImport.request('work/trades',{token:oldMember})).status,401);
 const login=await afterImport.post('auth/login',{username:'portable',password:'passphrase of length'});
 assert.equal(login.status,200);
 const {trades}=await (await afterImport.request('work/trades',{token:await tokenOf(login)})).json();
 assert.equal(trades.length,1);
 assert.equal((await hosted.request('work/admin',{token:await hosted.adminLogin()})).status,200);
});

test('GitHub save detects stale remote versions and restore will not replace local edits',async t=>{
 const {machine,interact,puts,onWrite}=githubFixture(t);
 const first=machine(), second=machine();
 await first.setup();const admin=await first.adminLogin();
 assert.equal((await interact(first,'save',admin)).status,200);
 assert.equal((await interact(second,'restore')).status,200);
 const secondAdmin=await second.adminLogin();
 await tokenOf(await first.register('early-member'));
 onWrite(async()=>{await tokenOf(await first.register('during-save'));});
 const concurrent=await interact(first,'save',admin);
 assert.equal(concurrent.status,200);assert.equal((await concurrent.json()).dirty,true);
 onWrite(null);
 assert.equal((await interact(second,'save',secondAdmin)).status,409);
 assert.equal((await interact(second,'restore',secondAdmin)).status,200);
 assert.equal((await interact(first,'restore',admin)).status,409);
 assert.equal((await interact(first,'save',admin)).status,200);
 assert.equal(puts(),3);
});

test('GitHub backups reject public destinations and remote hosts',async t=>{
 const {machine,interact,credentials,puts}=githubFixture(t,{isPrivate:false});
 const local=machine();
 const refused=await local.post('auth/setup',{...owner,...credentials});assert.equal(refused.status,428);
 assert.equal(puts(),0);
 const hosted=fixture();await hosted.setup();const hostedAdmin=await hosted.adminLogin();
 assert.equal((await hosted.request('github/save',{method:'POST',origin:'https://test.example',token:hostedAdmin,data:credentials})).status,404);
});

test('a separately initialized PC can replace only its empty, unlinked workspace with explicit confirmation',async t=>{
 const {machine,interact,credentials}=githubFixture(t);
 const original=machine(), other=machine();
 await original.setup();const admin=await original.adminLogin();
 assert.equal((await interact(original,'save',admin)).status,200);
 const separate={...owner,username:'different-admin',password:'different owner password'};
 assert.equal((await other.post('auth/setup',{...separate,...credentials})).status,200);const localAdmin=await other.adminLogin(separate.username,separate);
 assert.equal((await (await other.request('github/status',{token:localAdmin})).json()).canReplace,true);
 assert.equal((await interact(other,'restore',localAdmin)).status,409);
 const trade=await other.post('work/trades',payload,localAdmin);
 assert.equal(trade.status,201);
 assert.equal((await interact(other,'restore',localAdmin,{...credentials,replace:true})).status,409);
 const empty=machine();assert.equal((await empty.post('auth/setup',{...separate,...credentials})).status,200);const emptyAdmin=await empty.adminLogin(separate.username,separate);
 assert.equal((await interact(empty,'restore',emptyAdmin,{...credentials,replace:true})).status,200);
 assert.equal((await empty.post('auth/login',separate)).status,401);
 assert.equal((await empty.post('auth/login',owner)).status,200);
});

test('localhost blocks use without a verified token and only the admin can recover or rotate it',async t=>{
 const {machine,interact,credentials,revoked}=githubFixture(t);
 const local=machine();
 assert.equal((await local.post('auth/setup',owner)).status,400);
 assert.equal((await local.post('auth/setup',{...owner,...credentials,token:'github_pat_'+'z'.repeat(30)})).status,428);
 assert.equal(local.env.DB.sql.prepare('SELECT count(*) n FROM accounts').get().n,0);
 await local.setup();
 const normal=await tokenOf(await local.post('auth/login',owner));
 const admin=await local.adminLogin();
 const stored=()=>local.env.DB.sql.prepare('SELECT token_ciphertext FROM github_connection').get()?.token_ciphertext;
 assert.ok(stored()&&!stored().includes(credentials.token));
 assert.equal((await interact(local,'connect',normal)).status,403);
 assert.equal((await local.post('github/connect',credentials,admin)).status,403);
 local.env.DB.sql.exec('DELETE FROM github_connection');
 const denied=await local.request('work/trades',{token:normal});
 assert.equal(denied.status,428);assert.equal((await denied.json()).code,'github_required');
 assert.equal((await local.post('auth/login',owner)).status,428);
 assert.equal((await local.register('blocked')).status,428);
 const recovery=await local.adminLogin();
 assert.equal((await interact(local,'connect',recovery)).status,200);
 const previous=stored();
 assert.equal((await interact(local,'connect',recovery,{...credentials,token:'github_pat_'+'z'.repeat(30)})).status,428);
 assert.equal(stored(),previous);
 revoked.add(credentials.token);
 t.mock.timers.enable({apis:['Date'],now:Date.now()+61_000});
 assert.equal((await local.request('market',{token:normal})).status,428);
 const nextToken='github_pat_'+'y'.repeat(30);
 const rotated=await interact(local,'connect',recovery,{...credentials,token:nextToken});
 assert.equal(rotated.status,200);assert.equal((await rotated.text()).includes(nextToken),false);
 assert.notEqual(stored(),previous);assert.equal(stored().includes(nextToken),false);
 assert.equal((await local.request('market',{token:normal})).status,200);
 assert.equal((await local.post('auth/login',owner)).status,200);
});
