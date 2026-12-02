import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizedBars,optionScan,priceScan,quoteComparison,strategyGuide} from '../public/research.js';
import {presets} from '../public/engine.js';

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
 const chain={spot:100,source:'Tradier sandbox (delayed)',expiry:'2025-02-21',rows:[row('P',80,1.4,1.5,-.08),row('P',85,3,3.1,-.2),row('C',105,3.5,3.6,.2),row('C',110,1,1.1,.08)]};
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
