import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import app from '../src/index.js';
const payload={symbol:'SPY',type:'Stock',strategy:'Long Stock',qty:10,fee:1,entries:[{kind:'PAM',name:'User setup'},{kind:'Technical',name:'Breakout'}],legs:[{right:'S',qty:1,multiplier:1,premium:100}]};
function database(){
 const sql=new DatabaseSync(':memory:');
 for(const file of ['0001_initial.sql','0002_workspace.sql'])sql.exec(readFileSync(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
 return {sql,prepare(text){const stmt=sql.prepare(text);return {bind(...args){return {first:()=>stmt.get(...args)||null,all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};}};},batch(stmts){sql.exec('BEGIN');try{const results=stmts.map(s=>s.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
}
const owner={email:'owner@example.test',password:'owner primary passphrase',second:'owner second passphrase',setupKey:'installation key for tests'};
const cookieOf=r=>r.headers.get('set-cookie')?.split(';')[0];
function fixture(overrides={}){
 const env={DB:database(),BOOTSTRAP_KEY:owner.setupKey,...overrides};
 const request=(path,{method='GET',data,cookie,origin}={})=>app.request('https://test.example/api/'+path,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},body:data?JSON.stringify(data):undefined},env);
 const post=(path,data,cookie)=>request(path,{method:'POST',data,cookie});
 const register=email=>post('auth/register',{email,password:'passphrase of length'});
 const setup=async()=>{const r=await post('auth/setup',owner);assert.equal(r.status,200,await r.clone().text());return r;};
 const challenge=async email=>{const r=await post('auth/challenge',{email,password:owner.password});assert.equal(r.status,200);return (await r.json()).challenge;};
 const elevate=async email=>cookieOf(await post('auth/verify',{challenge:await challenge(email),second:owner.second}));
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
 const register=async email=>{
  const res=await request('auth/register','POST',{email,password:'a unique test password'});
  assert.equal(res.status,200);
  return res.headers.get('set-cookie').split(';')[0];
 };
 const first=await register('appearance@example.test'),second=await register('another@example.test');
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
 const memberEmail='member@example.test',member=cookieOf(await register(memberEmail)),admin=await elevate(memberEmail);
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
 const {audit}=await (await request('work/audit',{cookie:admin})).json();assert.equal(audit.length,2);assert.ok(audit.every(a=>a.actor!==a.account&&a.trade===id));
 assert.equal(env.DB.sql.prepare('SELECT email FROM accounts WHERE id=?').get(audit[0].actor).email,owner.email);
 assert.equal((await post('auth/logout',{},admin)).status,200);assert.equal((await request('work/trades',{cookie:admin})).status,401);
});
test('historical stock plan supports preview, next-run exit, and deduplication',async()=>{
 const {setup,register,request}=fixture();await setup();const cookie=cookieOf(await register('plan@example.test'));
 const send=(path,data)=>request('work/'+path,{method:data?'POST':'GET',cookie,data});
 const response=await send('plans',{symbol:'SPY',side:'long',from:'2025-01-01',entry:100,stop:95,target:108,enabled:true});assert.equal(response.status,201);const {id}=await response.json();
 const entry={date:'2025-01-02',open:99,high:105,low:96,close:103},exit={date:'2025-01-03',open:104,high:109,low:101,close:108};
 const run=async(bars,apply)=>{const r=await send(`plans/${id}/run`,{bars,apply});assert.equal(r.status,200);return r.json();};
 assert.equal((await run([entry],false)).applied,false);assert.equal((await run([entry],true)).applied,true);assert.equal((await run([exit],true)).applied,true);assert.equal((await run([entry,exit],true)).applied,false);
 const {trades}=await (await send('trades')).json();assert.equal(trades.length,1);assert.equal(trades[0].legs[0].premium,99);assert.equal(trades[0].exit.value,108);assert.equal(trades[0].source,'Historical simulation');
});

test('bootstrap is transactional and challenges are single-use, scoped and time-limited',async()=>{
 const {env,request,post,register,challenge}=fixture();
 assert.equal((await register('before@example.test')).status,403);
 assert.equal((await post('auth/setup',{...owner,setupKey:'invalid'})).status,403);
 assert.equal((await post('auth/setup',{...owner,second:owner.password})).status,400);
 const results=await Promise.all([post('auth/setup',owner),post('auth/setup',{...owner,email:'other@example.test'})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM accounts').get().n,1);
 const ownerEmail=env.DB.sql.prepare('SELECT email FROM accounts').get().email;
 const used=await challenge(ownerEmail);
 assert.equal((await post('auth/verify',{challenge:used,second:'incorrect passphrase'})).status,401);
 assert.equal((await post('auth/verify',{challenge:used,second:owner.second})).status,401);
 const expired=await challenge(ownerEmail);env.DB.sql.exec('UPDATE admin_challenges SET expires=0');
 assert.equal((await post('auth/verify',{challenge:expired,second:owner.second})).status,401);
 const token=await challenge(ownerEmail), admin=cookieOf(await post('auth/verify',{challenge:token,second:owner.second}));
 assert.equal((await (await request('session',{cookie:admin})).json()).user.role,'admin');
 env.DB.sql.exec('UPDATE sessions SET expires=0 WHERE workspace IS NOT NULL');
 assert.equal((await request('work/admin',{cookie:admin})).status,401);
});

test('registration pause and account controls revoke access without modifying trade records',async()=>{
 const {request,post,register,setup,elevate}=fixture();await setup();
 const email='member@example.test',password='passphrase of length',member=cookieOf(await register(email));
 const admin=await elevate(owner.email);
 assert.equal((await post('work/admin/registration',{enabled:false},member)).status,403);
 assert.equal((await post('work/admin/registration',{enabled:false},admin)).status,200);
 assert.equal((await register('another@example.test')).status,403);
 assert.equal((await post('auth/login',{email,password})).status,200);
 assert.equal((await post('work/trades',payload,member)).status,201);
 assert.equal((await post('work/admin/disable',{email},admin)).status,200);
 assert.equal((await request('work/trades',{cookie:member})).status,401);
 assert.equal((await post('auth/login',{email,password})).status,401);
 assert.equal((await post('work/admin/enable',{email},admin)).status,200);
 assert.equal((await post('work/admin/reset',{email,password:'a replacement passphrase'},admin)).status,200);
 assert.equal((await post('auth/login',{email,password})).status,401);
 const updated=cookieOf(await post('auth/login',{email,password:'a replacement passphrase'}));
 assert.equal((await (await request('work/trades',{cookie:updated})).json()).trades.length,1);
 assert.equal((await request('work/admin',{cookie:updated})).status,403);
 const selected=cookieOf(await post('work/admin/open',{email},admin));
 assert.equal((await (await request('session',{cookie:selected})).json()).user.actor,owner.email);
 assert.equal((await request('work/admin',{cookie:admin})).status,401);
});

test('collections isolate portfolios, and archived chains retain contracts, origin and bounded pagination',async()=>{
 const {request,post,register,setup,env}=fixture();await setup();
 const member=cookieOf(await register('member@example.test')),other=cookieOf(await register('other@example.test'));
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
