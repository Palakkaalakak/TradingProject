import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import app from '../src/index.js';
const payload={symbol:'SPY',type:'Stock',strategy:'Long Stock',qty:10,fee:1,entries:[{kind:'PAM',name:'User setup'},{kind:'Technical',name:'Breakout'}],legs:[{right:'S',qty:1,multiplier:1,premium:100}]};
function database(){const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../migrations/0001_initial.sql',import.meta.url),'utf8'));
 return {prepare(text){const stmt=sql.prepare(text);return {bind(...args){return {first:()=>stmt.get(...args)||null,all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};}};},batch(stmts){sql.exec('BEGIN');try{const results=stmts.map(s=>s.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};}
test('workspace and market endpoints require an active account; accents are scoped to it',async()=>{
 const env={DB:database()};
 const request=(path,method='GET',body,cookie)=>app.request(`https://test.example/api/${path}`,{
  method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined
 },env);
 const routes=['work/trades','market','chain?symbol=SPY'];
 for(const path of routes)assert.equal((await request(path)).status,401,path);
 assert.equal((await (await request('session')).json()).user,null);
 assert.equal((await request('ready')).status,200);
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
 const env={DB:database(),ADMIN_EMAIL:'admin@example.test',ADMIN_SETUP_KEY:'test-only-secret'};
 const request=(path,{method='GET',data,cookie,origin}={})=>app.request('https://test.example/api/'+path,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},body:data?JSON.stringify(data):undefined},env);
 const register=async(email,setupKey)=>request('auth/register',{method:'POST',data:{email,password:'passphrase of length',setupKey}});
 assert.equal((await request('work/trades')).status,401);assert.equal((await register('admin@example.test','wrong')).status,403);
 const adminReg=await register('admin@example.test',env.ADMIN_SETUP_KEY), memberReg=await register('member@example.test');
 for(const flag of ['Secure','HttpOnly','SameSite=Strict'])assert.ok(adminReg.headers.get('set-cookie').split('; ').includes(flag));const admin=adminReg.headers.get('set-cookie').split(';')[0],member=memberReg.headers.get('set-cookie').split(';')[0];
 const post=(path,data,cookie)=>request(path,{method:'POST',data,cookie});
 assert.equal((await request('work/audit',{cookie:member})).status,403);
 assert.equal((await request('work/trades',{method:'POST',data:payload,cookie:admin,origin:'https://other.example'})).status,403);
 assert.equal((await post('work/trades',{...payload,effective:'2025-01-02T16:00:00Z',reason:'Original statement'},member)).status,403);
 const opened=await post('work/trades',{...payload,effective:'2025-01-02T16:00:00Z',reason:'Original statement'},admin);assert.equal(opened.status,201);const {id}=await opened.json();
 assert.deepEqual((await (await request('work/trades',{cookie:member})).json()).trades,[]);
 assert.equal((await post(`work/trades/${id}/close`,{value:110,fee:1},member)).status,404);
 assert.equal((await post(`work/trades/${id}/close`,{value:110,fee:1,effective:'2025-01-03T16:00:00Z',reason:'Original close'},admin)).status,200);
 assert.equal((await post(`work/trades/${id}/close`,{value:112,fee:1,effective:'2025-01-04T16:00:00Z',reason:'Duplicate'},admin)).status,409);
 const {trades}=await (await request('work/trades',{cookie:admin})).json();assert.equal(trades[0].effective,'2025-01-02T16:00:00.000Z');assert.equal(trades[0].exit.value,110);assert.equal(trades[0].entries.length,2);assert.equal(trades[0].reason,undefined);
 assert.equal(trades[0].entrySnapshot.market.status,'not-captured-for-backdated-entry');assert.equal(trades[0].entrySnapshot.timeNY,'11:00:00');assert.ok(trades[0].exit.recorded>trades[0].exit.effective);
 const {audit}=await (await request('work/audit',{cookie:admin})).json();assert.equal(audit.length,2);assert.ok(audit.every(a=>a.actor===a.account&&a.trade===id));
 assert.equal((await post('auth/logout',{},admin)).status,200);assert.equal((await request('work/trades',{cookie:admin})).status,401);
});
test('historical stock plan supports preview, next-run exit, and deduplication',async()=>{
 const env={DB:database()}; const r=await app.request('/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'plan@example.test',password:'passphrase of length'})},env);const cookie=r.headers.get('set-cookie').split(';')[0];
 const send=(path,data)=>app.request('/api/work/'+path,{method:data?'POST':'GET',headers:{cookie,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined},env);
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
 const env={DB:database(),TRADIER_TOKEN:'mock'};
 const register=await app.request('/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'snapshot@example.test',password:'passphrase of length'})},env);
 const cookie=register.headers.get('set-cookie').split(';')[0];
 const send=(path,data)=>app.request('/api/work/'+path,{method:data?'POST':'GET',headers:{cookie,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined},env);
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
