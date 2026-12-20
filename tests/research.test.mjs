import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizedBars,optionScan,priceScan,quoteComparison,strategyGuide} from '../public/research.js';
import {presets,tradeExpectancy} from '../public/engine.js';

const bar=(date,open,high,low,close)=>({date,open,high,low,close});
test('completed price evidence rejects duplicate, weekend, future and impossible bars and recognizes Force Strike',()=>{
 const valid=[bar('2025-01-06',101,105,99,102),bar('2025-01-07',102,104,100,101),bar('2025-01-08',101,102,96,98),bar('2025-01-09',98,104,97,103)];
 const before='2025-01-17', raw=[...valid,bar('2025-01-11',1,2,1,2),bar('2025-01-17',1,2,1,2),bar('2025-01-14',9,3,2,3),...Array(2).fill(bar('2025-01-15',1,2,1,2))];
 assert.deepEqual(normalizedBars(raw,before),valid);
 assert.ok(priceScan(valid).some(h=>h.name==='Force Strike'&&h.direction==='Bullish'&&h.level===99));
 assert.equal(priceScan(valid.slice(0,-1)).some(h=>h.name==='Force Strike'),false);
});

test('option candidates require quoted liquidity, observed delta and conservative credits',()=>{
 const row=(right,strike,bid,ask,delta)=>({right,strike,bid,ask,delta,oi:200});
 const chain={spot:100,source:'IBKR · Delayed',expiry:'2025-02-21',rows:[row('P',80,1.4,1.5,-.08),row('P',85,3,3.1,-.2),row('C',105,3.5,3.6,.2),row('C',110,1,1.1,.08)]};
 const at=Date.parse('2025-01-10T20:00Z');
 assert.deepEqual(optionScan(chain,at).candidates.map(c=>c.name),['Iron Condor','Jade Lizard']);
 assert.equal(optionScan({...chain,stale:true},at).candidates.length,0);
 assert.equal(optionScan({...chain,rows:chain.rows.map(o=>({...o,delta:null}))},at).candidates.length,0);
});

test('quote replay uses exact contracts, signed bid/ask marks and recorded costs',()=>{
 const common={expiry:'2025-03-21',right:'C',multiplier:100};
 const trade={type:'Options',symbol:'SPY',fee:2,qty:2,legs:[{...common,strike:100,qty:1,premium:2},{...common,strike:105,qty:-1,premium:1}]};
 const snapshot={symbol:'SPY',spot:104,rows:[{...common,strike:100,bid:3,ask:4},{...common,strike:105,bid:1,ask:2}]};
 assert.equal(quoteComparison(trade,snapshot),-2);
 assert.equal(quoteComparison(trade,snapshot,{spread:false}),198);
 assert.equal(quoteComparison(trade,{...snapshot,rows:snapshot.rows.slice(0,1)}),null);
 assert.equal(quoteComparison(trade,{...snapshot,symbol:'QQQ'}),null);
 for(const [name,recipe] of Object.entries(presets))assert.equal(strategyGuide(name).legs.length,recipe.length);
});

import {readFileSync} from 'node:fs';
import {combineSymbols,parseSymbols,isSymbol,scanSetups,priceProfiles,selectScanResults,rankScanResults,scanContext,scanFundamentals,MAX_SYMBOLS} from '../public/setups.js';

function fixture(n=300){
 return Array.from({length:n},(_,i)=>({date:new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10),open:100,close:101,high:103,low:98,volume:300000}));
}
test('broad range prefilters keep near misses without weakening focused sweeps',()=>{
 const bars=fixture(30);
 Object.assign(bars.at(-1),{low:90,close:95});
 assert.equal(scanSetups(bars,{ids:['sweep']}).signals.length,0);
 assert.match(scanSetups(bars,{ids:['sweep'],mode:'broad'}).signals[0].reason,/probed/);
 bars.at(-1).close=100;
 const strict=scanSetups(bars,{ids:['sweep']}).signals[0];
 assert.equal(strict.direction,'Bullish');
 assert.equal(strict.level,98);
 bars.push({...fixture(31).at(-1)});
 assert.equal(scanSetups(bars,{ids:['sweep']}).signals.length,0);
 assert.equal(scanSetups(bars,{ids:['sweep'],lookback:3}).signals[0].date,strict.date);
});
test('focused profiles report missing volume and insufficient long-window history',()=>{
 const bars=fixture(55).map(({volume,...bar})=>bar);
 const {unavailable,indicators}=scanSetups(bars,{ids:['base','explosive','mvr','capitulation','bmr']});
 assert.equal(unavailable.length,5);
 assert.equal(indicators.adv20,null);
 assert.equal(indicators.sma50,101);
 assert.equal(indicators.sma200,null);
 assert.equal(scanSetups(bars,{ids:['mvr'],mode:'broad'}).unavailable.length,0);
});
test('broad screening preserves focused profile/direction hits on deterministic OHLCV series',()=>{
 let seed=42;const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
 const bars=fixture(450);let last=100;
 for(const b of bars){b.open=last;b.close=Math.max(10,last+(rand()-.5)*12);b.high=Math.max(b.open,b.close)+rand()*6;b.low=Math.min(b.open,b.close)-rand()*5;b.volume=300000+rand()*800000;last=b.close;}
 const observed=new Set();
 for(let n=15;n<=bars.length;n++){
  const seq=bars.slice(0,n), focused=scanSetups(seq).signals, broad=scanSetups(seq,{mode:'broad'}).signals;
  for(const hit of focused){observed.add(hit.profile);assert.ok(broad.some(b=>b.profile===hit.profile&&b.direction===hit.direction),hit.profile);}
 }
 assert.ok(observed.size>=4);
});
test('constituents cover the benchmark and fit reusable watchlists',()=>{
 const data=JSON.parse(readFileSync(new URL('../public/sp500.json',import.meta.url)));
 const rows=data.constituents, symbols=rows.map(r=>r[0]);
 assert.ok(rows.length>=500&&rows.length<=MAX_SYMBOLS);
 assert.equal(new Set(symbols).size,rows.length);
 assert.ok(symbols.every(isSymbol));assert.ok(symbols.includes('BRK.B'));
 assert.equal(new Set(rows.map(r=>r[2])).size,11);
 assert.equal(new Set(priceProfiles.map(p=>p.id)).size,priceProfiles.length);
});
test('union and intersection preserve display order and deduplicate pasted tickers',()=>{
 const first=parseSymbols('spy, NVDA; spy\nBRK.B'), second=parseSymbols('nvda spy; AAPL');
 assert.deepEqual(combineSymbols([first,second]),['SPY','NVDA','BRK.B','AAPL']);
 assert.deepEqual(combineSymbols([first,second],'all'),['SPY','NVDA']);
 assert.deepEqual(combineSymbols([],'all'),[]);
});
test('candidate, all, and issue views preserve coverage and separate simulation',()=>{
 const rows=[{symbol:'A',price:{signals:[{profile:'sweep',direction:'Bullish'},{profile:'force',direction:'Bearish'}],indicators:{close:100,adv20:200000},unavailable:['base']}},{symbol:'B',price:{error:'No history'}},{symbol:'C',options:{near:12,source:'Simulated'}},{symbol:'D',options:{near:12,source:'Tradier'}}];
 assert.deepEqual(selectScanResults(rows,{profiles:['sweep','force'],join:'all'}).map(r=>r.symbol),['A']);
 assert.deepEqual(selectScanResults(rows,{profiles:['sweep','force'],join:'all',direction:'Bullish'}),[]);
 assert.deepEqual(selectScanResults(rows,{show:'all',minVolume:9e9}),rows);
 assert.deepEqual(selectScanResults(rows,{show:'issues'}).map(r=>r.symbol),['A','B']);
 assert.deepEqual(selectScanResults(rows,{kind:'options'}).map(r=>r.symbol),['D']);
 assert.deepEqual(selectScanResults(rows,{kind:'both'}).map(r=>r.symbol),['A','D']);
});


test('course candle presets need the range location in focused mode',()=>{
 const bars=fixture(25);
 Object.assign(bars.at(-2),{open:102,close:100});
 Object.assign(bars.at(-1),{open:99,high:105,close:104,low:98.5});
 const ids=['engulfing','pin'];
 assert.equal(scanSetups(bars,{ids}).signals.length,0);
 assert.equal(scanSetups(bars,{ids,mode:'broad'}).signals[0].profile,'engulfing');
 bars.at(-1).low=97;
 assert.equal(scanSetups(bars,{ids}).signals[0].profile,'engulfing');
 Object.assign(bars.at(-1),{open:102,high:103,close:102.5,low:94});
 assert.equal(scanSetups(bars,{ids}).signals[0].profile,'pin');
});

test('benchmark comparisons use matching dates and stale or missing revenue cannot satisfy a growth floor',()=>{
 const bars=fixture(270), spy=bars.map((b,i)=>({...b,close:100+i}));
 const ctx=scanContext(bars,spy);
 assert.ok(ctx.relative20<0);assert.equal(ctx.regime,'bull');assert.ok(ctx.highDistance252>0);
 assert.equal(scanContext(bars,spy.slice(0,-1)).relative20,null);
 const asOf='2026-12-04T00:00:00Z', raw={source:'VMI',statementsAsOf:asOf,statements:{annual:{revenue:[{end:'2025-12-31',value:110},{end:'2024-12-31',value:100}]}}};
 const fresh=scanFundamentals(raw,Date.parse('2026-12-05'));assert.equal(fresh.stale,false);assert.ok(fresh.revenueGrowth>9.9);
 const expired=scanFundamentals(raw,Date.parse('2026-12-25'));assert.equal(expired.stale,true);
 const price={signals:[{profile:'mvr',direction:'Bullish'}],context:ctx,indicators:{close:100,adv20:200000}};
 const rows=[{symbol:'OLD',price,fundamentals:expired},{symbol:'NONE',price},{symbol:'FRESH',price,fundamentals:fresh}];
 assert.deepEqual(selectScanResults(rows,{minGrowth:0,minDollar:1e7}).map(r=>r.symbol),['FRESH']);
 assert.equal(selectScanResults(rows,{minRelative:0}).length,0);
 assert.equal(rankScanResults(rows,'revenue')[0].symbol,'FRESH');
});

test('swing pivots are only emitted on the third completed right-hand bar',()=>{
 const bars=fixture(7).map((b,i)=>({...b,high:i===3?120:110,low:95+i}));
 assert.equal(scanSetups(bars.slice(0,-1),{ids:['swing']}).signals.length,0);
 const {signals:[hit]}=scanSetups(bars,{ids:['swing']});
 assert.ok(hit);
 assert.equal(hit.date,bars[6].date);
 assert.equal(hit.phase,'Structure');
 assert.equal(hit.level,120);
 assert.match(hit.reason,new RegExp(bars[3].date));
});

test('365-session base watch and multi-average retracement disclose their evidence',()=>{
 const bars=fixture(365).map((b,i)=>({...b,open:49+i/4,close:50+i/4,high:51+i/4,low:48+i/4,volume:350000}));
 const ids=['base-ready','pullback'];
 assert.ok(scanSetups(bars.slice(1),{ids}).unavailable.includes('base-ready'));
 bars.at(-2).low=120;
 const {signals}=scanSetups(bars,{ids});
 assert.equal(signals.find(h=>h.profile==='base-ready')?.phase,'Watch');
 assert.match(signals.find(h=>h.profile==='pullback')?.reason??'',/SMA50.*four sessions/);
});

test('option scanner labels missing inputs as a coverage issue, not illiquidity',()=>{
 const chain={source:'IBKR',spot:100,expiry:'2025-02-21',rows:[{strike:100,right:'C',bid:1,ask:1.1,oi:null}]};
 const options=optionScan(chain,Date.parse('2025-01-10'));
 assert.equal(options.near,0);
 assert.equal(options.coverage.quoted,1);
 assert.match(options.coverage.warning,/open interest/);
 assert.equal(selectScanResults([{symbol:'SPY',options}],{kind:'options',show:'issues'}).length,1);
});

test('trade expectancy includes both round-trip costs and compounding',()=>{
 const assumptions={winRate:50,winR:1.5,lossR:1,costR:.05,risk:2,losses:5};
 const r=tradeExpectancy(assumptions);
 assert.equal(r.expectedR,.2);
 assert.ok(Math.abs(r.breakEven-42)<1e-9);
 assert.ok(Math.abs(r.drawdown-10.068183867)<.01);
 assert.throws(()=>tradeExpectancy({...assumptions,risk:100}));
});
