import test from 'node:test';
import assert from 'node:assert/strict';
import {presets,profile,pnl,mid,model,expirationTime,createSpread,sizeTrade,stockSizing,backfill,entryGroups} from '../public/engine.js';

test('entry quotes preserve provenance and exclude stale, undated and future quotes from movement groups',async()=>{
 const effective='2026-12-02T16:00:00Z',at=Date.parse(effective);
 const q={last:100.25,changePct:0,volume:500,averageVolume:700,tradeTime:at-15*60000,dataType:'Delayed'};
 const client=marketClient();
 const env={IB:{fetch:async (url,options)=>{
  assert.equal(new URL(url).origin,'http://ib.internal');
  assert.equal(new URL(url).searchParams.get('symbols'),'AAPL,SPY,QQQ,IWM');
  assert.equal(options.method,'GET');
  return Response.json({AAPL:{...q,name:'Apple Inc.',exchange:'NASDAQ'},SPY:{...q,tradeTime:at-31*60000},QQQ:{...q,tradeTime:at+1},IWM:{...q,tradeTime:null}});
 }}};
 const {company,...market}=await client.entryQuotes(env,'AAPL',effective);
 assert.deepEqual(company,{name:'Apple Inc.',type:'stock',exchange:'NASDAQ',source:'IBKR'});
 assert.equal(market.security.status,'delayed');assert.equal(market.security.changePct,0);assert.equal(market.security.volume,500);
 assert.deepEqual(market.benchmarks.map(q=>q.status),['stale','after-entry','missing']);
 assert.equal(market.benchmarks[1].last,null);
 assert.deepEqual(entryGroups({company,market},'symbolMove'),['Within ±0.25% · IBKR delayed']);
 assert.deepEqual(entryGroups({market},'benchmarkMove'),['Not captured']);
 const demo=await client.entryQuotes(null,'UNKNOWN',effective,true);
 assert.equal(demo.security.status,'missing');assert.equal(demo.company,null);
 assert.deepEqual(entryGroups({market:demo},'benchmarkMove'),['Up 0.25–1% · Simulated reference']);
 assert.deepEqual(entryGroups(null,'sector'),['Not captured']);
 assert.deepEqual(entryGroups({timeNY:null},'timeNY'),['Not captured']);
 assert.deepEqual(entryGroups({timeNY:'09:29:59'},'timeNY'),['Before 9:30']);
});
import {marketClient,simulated,watch} from '../src/market.js';
const date='2026-12-18', later='2027-01-15', now=Date.parse('2026-12-02T15:00:00Z');
const leg=(right,strike,qty,premium,expiry=date)=>({right,strike,qty,premium,expiry,multiplier:100});
test('vertical payoff uses transaction sign and contract size',()=>{
 const ls=[leg('P',100,1,5),leg('P',90,-1,2)];assert.deepEqual(profile(ls),{profit:700,loss:300,breaks:[97],cost:300});assert.equal(pnl(ls,85),700);assert.equal(pnl(ls,110),-300);
});
test('credit condor has two break-evens, short tails stay unbounded',()=>{
 const ls=[leg('P',90,1,1),leg('P',95,-1,2),leg('C',105,-1,2),leg('C',110,1,1)];assert.deepEqual(profile(ls),{profit:200,loss:300,breaks:[93,107],cost:-200});
 assert.equal(profile([leg('C',100,-1,2)]).loss,Infinity);assert.equal(profile([leg('C',100,1,2)]).profit,Infinity);assert.equal(profile([leg('P',100,-1,2)]).loss,9800);
});
test('cover, mixed expiry, and chart model are distinguished',()=>{
 assert.equal(profile([leg('S',0,1,98,''),leg('C',105,-1,2)]).profit,900);
 const ls=[leg('C',100,-1,3),leg('C',100,1,5,later)];assert.equal(profile(ls).loss,null);assert.ok(Number.isFinite(pnl(ls,100,20,.15,now)));assert.ok(model('C',100,100,30,.4)>model('C',100,100,30,.2));
 assert.equal(new Date(expirationTime('2026-07-17')).getUTCHours(),20);assert.equal(new Date(expirationTime(date)).getUTCHours(),21);
});
test('all presets generate usable legs across each demo symbol; calendars share a strike',()=>{
 for(const symbol of Object.keys(watch)){const front=simulated(symbol,undefined,now); const back=simulated(symbol,front.dates[4],now);for(const [name,recipe] of Object.entries(presets)){
  const legs=createSpread(name,[front,back],front.spot,front.spot,5);assert.equal(legs.length,recipe.length,`${symbol}: ${name}`);assert.ok(legs.every(l=>l.premium>0));if(name.endsWith('Calendar'))assert.equal(legs[0].strike,legs[1].strike);if(legs.length)assert.ok(Number.isFinite(pnl(legs,front.spot,7,0,now)));
 }}
 const front=simulated('SPY',undefined,now);const narrow=createSpread('Iron Condor',[front],front.spot,front.spot,0.5);assert.ok(narrow.every((l,i)=>!i||l.strike>narrow[i-1].strike));assert.throws(()=>createSpread('Put Calendar',[front],front.spot));
});
test('sizing applies allocation and fees and does not invent risk for unbounded positions',()=>{
 assert.equal(sizeTrade({equity:50000,risk:1,unitRisk:5,fee:1,cap:5000,reserve:100}),49);
 assert.equal(sizeTrade({equity:50000,risk:1,unitRisk:Infinity}),0);
 assert.equal(sizeTrade({equity:50000,risk:1,unitRisk:400,cap:10000,reserve:20000}),0);
});
test('stock replay handles gaps, ambiguity and reversed chronology',()=>{
 const p={side:'long',from:'2026-11-01',entry:100,stop:95,target:110};
 const a={date:'2026-11-02',open:98,low:92,high:112,close:101},b={date:'2026-11-03',open:93,low:91,high:111,close:102};
 assert.deepEqual(backfill(p,[b,a]),{entry:{date:a.date,price:98},exit:{date:b.date,price:93,reason:'Stop'},ambiguous:true});
 const short={...p,side:'short',target:90,stop:105};assert.equal(backfill(short,[{...a,open:102},{...b,high:103,low:89}]).exit.price,90);
 assert.equal(backfill(p,[{...a,low:null}]).entry,null);assert.equal(backfill(p,[a]).exit,null);
});
test('IB read paths preserve incremental ticks; outages never fall back to simulation',async()=>{
 let calls=0;
 const client=marketClient({fetcher:async ()=>new Response(null,{status:503})});
 const env={IB:{fetch:async url=>{
  const request=new URL(url);
  if(request.pathname==='/status')return Response.json({connected:true,status:'Connected'});
  if(request.pathname==='/quotes')return Response.json({SPY:{spot:525,changePct:0,dataType:'Live'}});
  if(request.pathname==='/fundamentals')return Response.json({source:'IBKR Gateway',data:{EPS:5}});
  if(request.pathname==='/history')return Response.json([{date,close:525}]);
  assert.equal(request.searchParams.get('start'),'20');
  assert.equal(request.searchParams.get('focus'),'1');
  if(++calls>2)return Response.json({error:'IB is disconnected.'},{status:503});
  return Response.json({spot:525,rows:[{bid:calls===1?null:1,ask:calls===1?null:2,last:null}]});
 }}};
 assert.equal((await client.chain(env,'SPY',date,{start:20,focus:true})).priced,0);
 assert.equal((await client.chain(env,'SPY',date,{start:20,focus:true})).priced,1);
 await assert.rejects(client.chain(env,'SPY',date,{start:20,focus:true}),/disconnected/);
 await assert.rejects(client.chain({},'SPY'),/needs the local Trading launcher/);
 const state=await client.market(env);assert.equal(state.ib.connected,true);
 assert.deepEqual(state.watch.SPY.slice(1),[525,0,'Live']);
 const missing=await client.market({});assert.equal(missing.ib.connected,false);assert.equal(missing.watch.SPY[1],null);
 assert.deepEqual(await client.history(env,'SPY',date,date),[{date,close:525}]);
 assert.equal((await client.fundamentals(env,'AAPL')).data.EPS,5);
});
test('measured demo cold/warm matrix: all symbols and all expirations',async t=>{
 const client=marketClient({now:()=>now}), cold=[],warm=[];
 for(const symbol of Object.keys(watch)){const initial=await client.chain(null,symbol,undefined,{demo:true});for(const expiry of initial.dates){let start=performance.now();const a=await client.chain(null,symbol,expiry,{demo:true});cold.push(performance.now()-start);start=performance.now();const b=await client.chain(null,symbol,expiry,{demo:true});warm.push(performance.now()-start);assert.equal(a.cache,'miss');assert.equal(b.cache,'hit');assert.ok(a.rows.length>=36);}}
 assert.ok(Math.max(...cold)<60000);assert.ok(warm.reduce((a,b)=>a+b)<cold.reduce((a,b)=>a+b));
 t.diagnostic(`${cold.length} symbol-expiry pairs; cold max ${Math.max(...cold).toFixed(2)} ms; warm max ${Math.max(...warm).toFixed(2)} ms (in-process)`);
});

test('Yahoo is keyless, cached, stock-display-only and stops when IB reconnects',async()=>{
 let connected=false,yahoo=[];
 const client=marketClient({now:()=>now,fetcher:async (url,options)=>{
  const u=new URL(url);
  assert.equal(u.host,'query2.finance.yahoo.com');
   assert.equal(options.headers.Authorization,undefined);
   yahoo.push(u.pathname);
   return Response.json({chart:{result:[{meta:{regularMarketPrice:112,regularMarketTime:now/1000-3600,
    currency:'USD',instrumentType:'EQUITY',regularMarketChangePercent:.5}}]}});
 }});
 const env={IB:{fetch:async(url,options)=>{
  const u=new URL(url);
  if(u.pathname==='/status')return Response.json({connected,status:connected?'Connected':'Disconnected'});
  if(u.pathname==='/retry'){assert.equal(options.method,'POST');connected=true;return Response.json({connected});}
  if(u.pathname==='/quotes')return Response.json(connected?{SPY:{spot:115,dataType:'Live'}}:{});
  return Response.json({error:'IB disconnected.'},{status:503});
 }}};
 const offline=await client.market(env,false,'BRK.B');
 assert.equal(offline.share.price,112);assert.equal(offline.share.source,'Yahoo Finance');assert.match(offline.share.quality,/stale/);
 assert.equal(offline.watch.SPY[1],112);assert.ok(yahoo.some(path=>path.endsWith('/BRK-B')));
 const count=yahoo.length;
 await assert.rejects(client.chain(env,'SPY'),/IB disconnected/);
 await assert.rejects(client.history(env,'SPY',date,date),/IB disconnected/);
 await assert.rejects(client.fundamentals(env,'SPY'),/IB disconnected/);
 assert.equal((await client.entryQuotes(env,'SPY',new Date(now).toISOString())).security.last,null);
 assert.equal((await client.market(env,true,'SPY')).share,null);
 await client.market(env,false,'BRK.B');assert.equal(yahoo.length,count);
 assert.equal((await client.retry(env)).connected,true);
 const recovered=await client.market(env,false,'BRK.B');
 assert.equal(recovered.share,null);assert.equal(recovered.watch.SPY[1],115);assert.equal(yahoo.length,count);
});


test('automatically sized long and short stock trades respect both caps and whole-share increments',()=>{
 const common={price:100,equity:10000,risk:1,allocation:10,fee:2};
 const long=stockSizing({...common,side:'Long',stop:98,target:106});
 assert.equal(long.auto,9);assert.equal(long.exposure,900);assert.equal(long.plannedLoss,22);assert.equal(long.rewardR,3);
 const short=stockSizing({...common,side:'Short',stop:105,target:90,allocation:90});
 assert.equal(short.auto,19);assert.equal(short.plannedLoss,99);assert.equal(short.rewardR,2);
 assert.equal(stockSizing({...common,side:'Short',stop:98}).auto,0);
 assert.equal(stockSizing({...common,side:'Long',stop:98,target:97}).validTarget,false);
});
