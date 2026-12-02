import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash,pbkdf2Sync} from 'node:crypto';
import app from '../src/index.js';
const payload={symbol:'SPY',type:'Stock',strategy:'Long Stock',qty:10,fee:1,entries:[{kind:'PAM',name:'User setup'},{kind:'Technical',name:'Breakout'}],legs:[{right:'S',qty:1,multiplier:1,premium:100}]};
const migrate=(sql,file)=>sql.exec(readFileSync(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
function database({legacy=false}={}){
 const sql=new DatabaseSync(':memory:');
 for(const file of ['0001_initial.sql','0002_workspace.sql'])migrate(sql,file);
 if(!legacy)migrate(sql,'0003_usernames.sql');
 return {sql,prepare(text){const stmt=sql.prepare(text);return {bind(...args){return {first:()=>stmt.get(...args)||null,all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};}};},batch(stmts){sql.exec('BEGIN');try{const results=stmts.map(s=>s.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
}
const owner={username:'owner',password:'owner primary passphrase',second:'owner second passphrase',setupKey:'installation key for tests'};
const cookieOf=r=>r.headers.get('set-cookie')?.split(';')[0];
function fixture(overrides={}){
 const env={DB:database(),BOOTSTRAP_KEY:owner.setupKey,...overrides};
 const request=(path,{method='GET',data,cookie,origin}={})=>app.request('https://test.example/api/'+path,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},body:data?JSON.stringify(data):undefined},env);
 const post=(path,data,cookie)=>request(path,{method:'POST',data,cookie});
 const register=username=>post('auth/register',{username,password:'passphrase of length'});
 const setup=async()=>{const r=await post('auth/setup',owner);assert.equal(r.status,200,await r.clone().text());return r;};
 const challenge=async username=>{const r=await post('auth/challenge',{username,password:owner.password});assert.equal(r.status,200);return (await r.json()).challenge;};
 const elevate=async username=>cookieOf(await post('auth/verify',{challenge:await challenge(username),second:owner.second}));
 return {env,request,post,register,setup,challenge,elevate};
}
test('workspace and market endpoints require an active account; accents are scoped to it',async()=>{
 const {request:send,setup}=fixture();
 const request=(path,method='GET',data,cookie)=>send(path,{method,data,cookie});
 const routes=['work/trades','market','chain?symbol=SPY'];
 for(const path of routes)assert.equal((await request(path)).status,401,path);
 assert.equal((await (await request('session')).json()).user,null);
 assert.equal((await request('ready')).status,200);
 await setup();
 const register=async username=>{
  const res=await request('auth/register','POST',{username,password:'a unique test password'});
  assert.equal(res.status,200);
  return res.headers.get('set-cookie').split(';')[0];
 };
 const first=await register('appearance'),second=await register('another');
 for(const path of routes)assert.equal((await request(path,'GET',undefined,first)).status,200,path);
 const defaults={equity:50000,risk:1,allocation:20,width:5,fee:0};
 assert.equal((await request('work/settings','PUT',{...defaults,accent:'constructor'},first)).status,400);
 assert.equal((await request('work/settings','PUT',{...defaults,accent:'violet'},first)).status,200);
 assert.equal((await request('work/settings','PUT',{...defaults,width:10},first)).status,200);
 const session=async cookie=>(await (await request('session','GET',undefined,cookie)).json()).user;
 assert.equal((await session(first)).settings.accent,'violet');
 assert.deepEqual((await session(second)).settings,{});
 assert.equal((await request('auth/logout','POST',{},first)).status,200);
 assert.equal(await session(first),null);
 for(const path of routes)assert.equal((await request(path,'GET',undefined,first)).status,401,path);
});
test('auth, account partitioning, admin timestamps and exactly one exit',async()=>{
 const {request,post,register,setup,elevate,env}=fixture();
 const setupResponse=await setup(), regularOwner=cookieOf(setupResponse);
 for(const flag of ['Secure','HttpOnly','SameSite=Strict'])assert.ok(setupResponse.headers.get('set-cookie').split('; ').includes(flag));
 const memberUsername='member',member=cookieOf(await register(memberUsername)),admin=await elevate(memberUsername);
 assert.equal((await request('work/audit',{cookie:regularOwner})).status,403);
 assert.equal((await request('work/audit',{cookie:member})).status,403);
 assert.equal((await request('work/trades',{method:'POST',data:payload,cookie:admin,origin:'https://other.example'})).status,403);
 assert.equal((await post('work/trades',{...payload,effective:'2025-01-02T16:00:00Z',reason:'Original statement'},member)).status,403);
 const opened=await post('work/trades',{...payload,effective:'2025-01-02T16:00:00Z',reason:'Original statement'},admin);assert.equal(opened.status,201);const {id}=await opened.json();
 assert.equal((await (await request('work/trades',{cookie:member})).json()).trades.length,1);
 assert.deepEqual((await (await request('work/trades',{cookie:regularOwner})).json()).trades,[]);
 assert.equal((await post(`work/trades/${id}/close`,{value:110,fee:1},regularOwner)).status,404);
 assert.equal((await post(`work/trades/${id}/close`,{value:110,fee:1,effective:'2025-01-03T16:00:00Z',reason:'Original close'},admin)).status,200);
 assert.equal((await post(`work/trades/${id}/close`,{value:112,fee:1,effective:'2025-01-04T16:00:00Z',reason:'Duplicate'},admin)).status,409);
 const {trades}=await (await request('work/trades',{cookie:admin})).json();assert.equal(trades[0].effective,'2025-01-02T16:00:00.000Z');assert.equal(trades[0].exit.value,110);assert.equal(trades[0].entries.length,2);assert.equal(trades[0].reason,undefined);
 assert.equal(trades[0].entrySnapshot.market.status,'not-captured-for-backdated-entry');assert.equal(trades[0].entrySnapshot.timeNY,'11:00:00');assert.ok(trades[0].exit.recorded>trades[0].exit.effective);
 const {audit}=await (await request('work/audit',{cookie:admin})).json();assert.equal(audit.length,2);assert.ok(audit.every(a=>a.actor!==a.account&&a.trade===id));
 assert.equal(env.DB.sql.prepare('SELECT username FROM accounts WHERE id=?').get(audit[0].actor).username,owner.username);
 assert.equal(audit[0].actor_username,owner.username);
 assert.equal((await post('auth/logout',{},admin)).status,200);assert.equal((await request('work/trades',{cookie:admin})).status,401);
});
test('historical stock plan supports preview, next-run exit, and deduplication',async()=>{
 const {setup,register,request}=fixture();await setup();const cookie=cookieOf(await register('plan'));
 const send=(path,data)=>request('work/'+path,{method:data?'POST':'GET',cookie,data});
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
 const cookie=cookieOf(await register('snapshot'));
 const send=(path,data)=>request('work/'+path,{method:data?'POST':'GET',cookie,data});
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

test('bootstrap is transactional and challenges are single-use, scoped and time-limited',async()=>{
 const {env,request,post,register,challenge}=fixture();
 assert.equal((await register('before')).status,403);
 assert.equal((await post('auth/setup',{...owner,setupKey:'invalid'})).status,403);
 assert.equal((await post('auth/setup',{...owner,second:owner.password})).status,400);
 const results=await Promise.all([post('auth/setup',owner),post('auth/setup',{...owner,username:'other'})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM accounts').get().n,1);
 const ownerUsername=env.DB.sql.prepare('SELECT username FROM accounts').get().username;
 const used=await challenge(ownerUsername);
 assert.equal((await post('auth/verify',{challenge:used,second:'incorrect passphrase'})).status,401);
 assert.equal((await post('auth/verify',{challenge:used,second:owner.second})).status,401);
 const expired=await challenge(ownerUsername);env.DB.sql.exec('UPDATE admin_challenges SET expires=0');
 assert.equal((await post('auth/verify',{challenge:expired,second:owner.second})).status,401);
 const token=await challenge(ownerUsername), admin=cookieOf(await post('auth/verify',{challenge:token,second:owner.second}));
 assert.equal((await (await request('session',{cookie:admin})).json()).user.role,'admin');
 env.DB.sql.exec('UPDATE sessions SET expires=0 WHERE workspace IS NOT NULL');
 assert.equal((await request('work/admin',{cookie:admin})).status,401);
});

test('new accounts require a unique case-insensitive username, not an email',async()=>{
 const {env,post,register,request}=fixture();
 assert.equal((await post('auth/setup',{...owner,username:'owner@example.test'})).status,403);
 const setup=await post('auth/setup',{...owner,username:'  Owner  '});
 assert.equal(setup.status,200);
 assert.equal((await (await request('session',{cookie:cookieOf(setup)})).json()).user.username,'owner');
 for(const name of ['ab','with spaces','_initial','user@example.test','u'.repeat(49)])assert.equal((await register(name)).status,400,name);
 assert.equal((await register(' Member.one-2_test ')).status,200);
 assert.equal((await register('MEMBER.ONE-2_TEST')).status,409);
 assert.equal((await post('auth/login',{username:' MEMBER.ONE-2_TEST ',password:'passphrase of length'})).status,200);
 assert.equal(env.DB.sql.prepare('SELECT count(legacy_login) n FROM accounts').get().n,0);
});

test('username migration preserves legacy credentials, existing sessions and linked trading data',async()=>{
 const DB=database({legacy:true});
 const {request,post,elevate}=fixture({DB});
 const oldLogin='owner@example.test', token='a'.repeat(64), salt='test-salt';
 const digest=pbkdf2Sync(owner.password,salt,100000,32,'sha256').toString('hex');
 DB.sql.prepare("INSERT INTO accounts(id,email,digest,salt,role) VALUES (?,?,?,?,'admin')").run('old-owner',oldLogin,digest,salt);
 DB.sql.prepare('INSERT INTO sessions(hash,account,expires) VALUES (?,?,?)').run(createHash('sha256').update(token).digest('hex'),'old-owner',Date.now()+60000);
 const stamp=new Date().toISOString();
 DB.sql.prepare('INSERT INTO trades(id,account,effective,recorded,payload) VALUES (?,?,?,?,?)').run('old-trade','old-owner',stamp,stamp,JSON.stringify(payload));
 migrate(DB.sql,'0003_usernames.sql');
 assert.deepEqual(DB.sql.prepare('PRAGMA foreign_key_check').all(),[]);
 const session=await (await request('session',{cookie:`verdant=${token}`})).json();
 assert.equal(session.user.username,'legacy-1');
 assert.equal(JSON.stringify(session).includes(oldLogin),false);
 assert.equal((await post('auth/setup',{...owner,username:session.user.username})).status,200);
 for(const username of [session.user.username,oldLogin]){
  const login=await post('auth/login',{username,password:owner.password});
  assert.equal(login.status,200);
  const result=await request('work/trades',{cookie:cookieOf(login)});
  assert.equal((await result.json()).trades[0].id,'old-trade');
 }
 const admin=await elevate(session.user.username);
 const controls=await (await request('work/admin',{cookie:admin})).json();
 assert.equal(controls.accounts[0].id,'old-owner');
 assert.equal(controls.accounts[0].username,session.user.username);
 assert.equal(JSON.stringify(controls).includes(oldLogin),false);
});

test('registration pause and account controls revoke access without modifying trade records',async()=>{
 const {request,post,register,setup,elevate}=fixture();await setup();
 const username='member',password='passphrase of length',member=cookieOf(await register(username));
 const admin=await elevate(owner.username);
 assert.equal((await post('work/admin/registration',{enabled:false},member)).status,403);
 assert.equal((await post('work/admin/registration',{enabled:false},admin)).status,200);
 assert.equal((await register('another')).status,403);
 assert.equal((await post('auth/login',{username,password})).status,200);
 assert.equal((await post('work/trades',payload,member)).status,201);
 assert.equal((await post('work/admin/disable',{username},admin)).status,200);
 assert.equal((await request('work/trades',{cookie:member})).status,401);
 assert.equal((await post('auth/login',{username,password})).status,401);
 assert.equal((await post('work/admin/enable',{username},admin)).status,200);
 assert.equal((await post('work/admin/reset',{username,password:'a replacement passphrase'},admin)).status,200);
 assert.equal((await post('auth/login',{username,password})).status,401);
 const updated=cookieOf(await post('auth/login',{username,password:'a replacement passphrase'}));
 assert.equal((await (await request('work/trades',{cookie:updated})).json()).trades.length,1);
 assert.equal((await request('work/admin',{cookie:updated})).status,403);
 const selected=cookieOf(await post('work/admin/open',{username},admin));
 assert.equal((await (await request('session',{cookie:selected})).json()).user.actor,owner.username);
 assert.equal((await request('work/admin',{cookie:admin})).status,401);
});

test('collections isolate portfolios, and archived chains retain contracts, origin and bounded pagination',async t=>{
 const {request,post,register,setup,env}=fixture();await setup();
 const member=cookieOf(await register('member')),other=cookieOf(await register('other'));
 const newPortfolio=await post('work/collections',{name:'Test',kind:'portfolio'},member);
 assert.equal(newPortfolio.status,201);const {id:portfolio}=await newPortfolio.json();
 assert.equal((await post('work/collections',{name:'test',kind:'portfolio'},member)).status,409);
 assert.equal((await request(`work/collections/${portfolio}`,{method:'PUT',data:{name:'Unauthorized'},cookie:other})).status,404);
 assert.equal((await post('work/trades',{...payload,portfolio},other)).status,404);
 assert.equal((await request(`work/collections/${portfolio}`,{method:'PUT',data:{name:'Renamed'},cookie:member})).status,200);
 assert.equal((await post('work/trades',{...payload,portfolio},member)).status,201);
 assert.equal((await (await request('work/trades',{cookie:member})).json()).trades[0].portfolio,portfolio);
 const watch=await post('work/collections',{name:'Candidates',kind:'watchlist',symbols:['SPY','SPY','QQQ']},member);
 assert.equal(watch.status,201);
 assert.deepEqual((await (await request('work/collections',{cookie:member})).json()).collections[1].symbols,['SPY','QQQ']);
 // Keep the model clock stable between the two independently generated chains.
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const chain=await (await request('chain?symbol=SPY',{cookie:member})).json(), input={symbol:'SPY',expiry:chain.expiry,mode:'demo'};
 const saved=await post('work/snapshots',input,member);assert.equal(saved.status,201);const {id}=await saved.json();
 assert.deepEqual(await (await post('work/snapshots',input,member)).json(),{id,duplicate:true});
 assert.equal((await request(`work/snapshots/${id}`,{cookie:other})).status,404);
 const {snapshot}=await (await request(`work/snapshots/${id}`,{cookie:member})).json();
 assert.equal(snapshot.source,'Simulated');assert.deepEqual(snapshot.rows,chain.rows);
 const {snapshots}=await (await request('work/snapshots?symbol=SPY',{cookie:member})).json();assert.equal(snapshots[0].id,id);
 assert.deepEqual((await (await request(`work/snapshots?before=${snapshots[0].captured}&cursor=${id}`,{cookie:member})).json()).snapshots,[]);
 assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM chain_snapshots').get().n,1);
 const scan=await post('work/scan',{symbol:'SPY',kind:'both',mode:'demo'},member);assert.equal(scan.status,200);
 const data=await scan.json();assert.ok(data.price.error);assert.equal(data.options.source,'Simulated');assert.deepEqual(data.options.candidates,[]);
});
