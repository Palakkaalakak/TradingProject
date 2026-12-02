import test from 'node:test';
import assert from 'node:assert/strict';
import {presets,profile,pnl,mid,model,expirationTime,createSpread,sizeTrade,backfill,entryGroups} from '../public/engine.js';

test('entry quotes preserve provenance and exclude stale, undated and future quotes from movement groups',async()=>{
 const effective='2026-12-02T16:00:00Z',at=Date.parse(effective);
 const q={last:'100.25',change_percentage:'0',volume:'500',average_volume:'700',trade_date:at-15*60000};
 const client=marketClient({fetcher:async url=>{
  assert.equal(new URL(url).searchParams.get('symbols'),'AAPL,SPY,QQQ,IWM');
  return Response.json({quotes:{quote:[{...q,symbol:'AAPL',type:'stock',exch:'Q',description:'Apple Inc.'},{...q,symbol:'SPY',trade_date:at-31*60000},{...q,symbol:'QQQ',trade_date:at+1},{...q,symbol:'IWM',trade_date:null}]}});
 }});
 const {company,...market}=await client.entryQuotes('mock','AAPL',effective);
 assert.deepEqual(company,{name:'Apple Inc.',type:'stock',exchange:'Q',source:'Tradier sandbox'});
 assert.equal(market.security.status,'delayed');assert.equal(market.security.changePct,0);assert.equal(market.security.volume,500);
 assert.deepEqual(market.benchmarks.map(q=>q.status),['stale','after-entry','missing']);
 assert.equal(market.benchmarks[1].last,null);
 assert.deepEqual(entryGroups({company,market},'symbolMove'),['Within ±0.25% · Tradier delayed']);
 assert.deepEqual(entryGroups({company,market},'benchmarkMove'),['Not captured']);
 const demo=await client.entryQuotes(null,'UNKNOWN',effective);
 assert.equal(demo.security.status,'missing');assert.equal(demo.company,null);
 assert.deepEqual(entryGroups({market:demo},'benchmarkMove'),['Up 0.25–1% · Simulated reference']);
 assert.deepEqual(entryGroups(null,'sector'),['Not captured']);
 assert.deepEqual(entryGroups({timeNY:null},'timeNY'),['Not captured']);
 assert.deepEqual(entryGroups({timeNY:'09:29:59'},'timeNY'),['Before 9:30']);
});
import {marketClient,simulated,tradierChain,watch} from '../src/market.js';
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
test('provider parser keeps missing data and rejects nonstandard multipliers',()=>{
 const raw={symbol:'X',strike:'100',contract_size:100,bid:0,ask:3,last:null,option_type:'call'};
 const rows=tradierChain({options:{option:[raw,{...raw,contract_size:10},{...raw,symbol:'Y',bid:4,ask:3,last:3.3}]}},date);
 assert.equal(rows.length,2);assert.equal(mid(rows[0]),null);assert.equal(mid(rows[1]),3.3);assert.equal(rows[0].iv,null);
});
test('provider single-flight, warm reuse, stale fallback and stale cutoff',async()=>{
 let requests=0, timestamp=now, outage=false;
 const client=marketClient({now:()=>timestamp,fetcher:async url=>{requests++;if(outage)return new Response('',{status:429});
  const payload=url.includes('expirations')?{expirations:{date:[date,later]}}:url.includes('quotes')?{quotes:{quote:{last:100}}}:{options:{option:{symbol:'C1',option_type:'call',strike:100,contract_size:100,bid:1,ask:2}}};return Response.json(payload);}});
 const [a,b]=await Promise.all([client.chain('mock','SPY'),client.chain('mock','SPY')]);assert.equal(requests,3);assert.equal(a.priced,1);assert.deepEqual(a,b);
 assert.equal((await client.chain('mock','SPY')).cache,'hit');assert.equal(requests,3);
 timestamp+=61000;outage=true;assert.equal((await client.chain('mock','SPY')).stale,true);
 timestamp+=301000;await assert.rejects(client.chain('mock','SPY'),/429/);
});
test('measured demo cold/warm matrix: all symbols and all expirations',async t=>{
 const client=marketClient({now:()=>now}), cold=[],warm=[];
 for(const symbol of Object.keys(watch)){const initial=await client.chain(null,symbol);for(const expiry of initial.dates){let start=performance.now();const a=await client.chain(null,symbol,expiry);cold.push(performance.now()-start);start=performance.now();const b=await client.chain(null,symbol,expiry);warm.push(performance.now()-start);assert.equal(a.cache,'miss');assert.equal(b.cache,'hit');assert.ok(a.rows.length>=36);}}
 assert.ok(Math.max(...cold)<60000);assert.ok(warm.reduce((a,b)=>a+b)<cold.reduce((a,b)=>a+b));
 t.diagnostic(`${cold.length} symbol-expiry pairs; cold max ${Math.max(...cold).toFixed(2)} ms; warm max ${Math.max(...warm).toFixed(2)} ms (in-process)`);
});
