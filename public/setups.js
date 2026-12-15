import {priceScan} from './research.js';

export const MAX_SYMBOLS=550, MAX_OPTION_SYMBOLS=24;
export const parseSymbols=text=>[...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
export const isSymbol=s=>typeof s==='string'&&/^[A-Z][A-Z0-9.-]{0,9}$/.test(s);
const stock='STOCK_TRADING', pam='PAM', options='OPTIONS';
const root='https://github.com/Palakkaalakak/TradingProject/blob/main/references/course/';
export const sourceLink=(file,anchor)=>`${root}${file}_MASTER_DOCUMENT.md#${anchor}`;
export const profiles=[
 ['sweep','False Top / False Bottom','PAM',pam,'the-false-top-and-the-false-bottom-anatomy-of-a-manipulated-move','Range sweep and reclaim','Confirm the swing, trend and chart timeframe.'],
 ['force','Force Strike','PAM',pam,'part-iv--force-strike-setups--screening-for-swing-trades','Mother bar, inside bar, false break and reclaim','Check weekly or two-day structure, trend and location.'],
 ['inside','Inside Bar Break','PAM',pam,'inside-bar-break-ibb-a-non-manipulation-fractal-continuation-strategy','Inside bar closes beyond the mother range','Check fractal trend and location.'],
 ['pullback','Trend Retracement','Stock',stock,'part-iii--the-core-trading-strategy--the-psychology-of-winning-traders','Directional moving averages and a recapture / rejection','Confirm swing structure, market regime and entry candle.'],
 ['base','Breakout Within / From Base','Stock',stock,'part-iv--market-snapper-foundations--screening-on-thinkorswim','Contraction + range break + aligned 50/150/200 SMAs','Review the base and weekly high-momentum list (course average volume floor: 200k).'],
 ['consolidation','Breakout From Consolidation','Stock',stock,'part-v--market-snapper-strategy-modules-two--three','20-session breakout after range contraction','Confirm which consolidation pattern, relative-strength rank and earnings.'],
 ['explosive','Explosive Breakout','Stock',stock,'introduction-to-the-third-lesson-block-the-explosive-breakout-strategy','Range breakout with relative volume and range expansion','Review the consolidation and catalyst; daily data cannot time intraday fills.'],
 ['mvr','Momentum Value Rotation (MVR)','Stock',stock,'the-complete-mvr-entry-rulebook','Bullish candle, rising lows, above SMA50 and OBV above EMA20','Validate earnings, valuation, benchmark relative strength and monthly ranking separately.'],
 ['smr','Slingshot Mean Reversion (SMR)','Stock',stock,'the-slingshot-mean-reversion-smr-strategy','Bollinger touch, stochastic extreme and directional rejection','Confirm strong support/resistance, trend and entry placement.'],
 ['bmr','Bollinger Mean Reversion (BMR)','Stock',stock,'the-bmr-strategy-methodology-and-expectancy','Band pierce, 2/3 wick and a six-month extreme','Confirm oscillator divergence, steepness and SPY regime; this is not full BMR validation.'],
 ['capitulation','Capitulation','Stock',stock,'capitulation-trading-and-the-course-closing-filters','10/260-session Williams %R extremes and one-white-soldier proxy','Check SPY above EMA20, the downtrend and room to the averages.'],
 ['engulfing','Engulfing Reversal','Stock',stock,'bullish-and-bearish-engulfing-patterns','Engulfing body at a recent range extreme','Confirm meaningful support or resistance and the broader trend.'],
 ['pin','Pin Bar Rejection','Stock',stock,'the-pin-bar-bullish-and-bearish','Dominant rejection wick at a recent range extreme','Confirm the level and do not treat the wick alone as a trigger.'],
 ['options','Options liquidity shortlist','Options',options,'part-vii--entry-criteria-trade-management--scanning-for-trades','Usable quotes and open interest; Iron Condor / Jade Lizard previews','Check earnings, IV rank, collateral, assignment and actual fills.']
].map(([id,name,family,file,anchor,rule,review])=>({id,name,family,url:sourceLink(file,anchor),rule,review}));
export const priceProfiles=profiles.filter(p=>p.family!=='Options');
export const manualCourse=[
 ['PAM','Majority Flush / UR1 / DR1',pam,'part-four-majority-flush-and-the-ur1dr1-reversal-structures','Mark the X/Y levels, locate the flush and confirm structure on the intended timeframe.'],
 ['PAM','Sweet Spot Entry / Exit',pam,'part-iii--manipulation-candle-patterns--the-sweet-spot-entryexit-method','Mark meaningful supply or demand and confirm the candle and intended execution level.'],
 ...[
  ['Cashflow Wheel','part-ii--the-cashflow-wheel--the-bull-call-spread','Review shares you would willingly own, assignment cash and covered-call inventory.'],
  ['Crouching Bull','part-vi--the-crouching-bull-strategy','Review volatility, strikes, capital and both payoff tails.'],
  ['Bull Bang Collar','part-viii--the-diagonal-spread--the-bull-bang-collar','Review the hedge, upside cap and both expirations where applicable.'],
  ['DS Hammer','part-ix--the-ds-hammer-strategy','Follow the guide’s setup and review liquidity, expiration and risk across legs.'],
  ['Calendar to Diagonal (C2D)','part-x--the-c2d-strategy-calendar-to-diagonal','Review the front/back months and the condition for adjusting the strikes.'],
  ['Bull Bang','part-xiii--the-bull-bang--the-earnings-probability-spread','Review the bullish thesis, downside exposure and expiration.'],
  ['Earnings Probability Spread','part-xiii--the-bull-bang--the-earnings-probability-spread','Confirm the earnings date, implied move and assumed volatility change.']
 ].map(([name,anchor,review])=>['Options',name,options,anchor,review])
].map(([family,name,file,anchor,review])=>({family,name,url:sourceLink(file,anchor),review}));

const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const avg=(bars,n,key='close')=>bars.length>=n&&bars.slice(-n).every(b=>Number.isFinite(b[key]))?mean(bars.slice(-n).map(b=>b[key])):null;
const ext=(bars,key,fn)=>fn(...bars.map(b=>b[key]));
const ema=(xs,n)=>xs.reduce((a,b)=>a+(b-a)*2/(n+1));
function range(bars,n){const w=bars.slice(-n);return [ext(w,'low',Math.min),ext(w,'high',Math.max)];}
function oscillator(bars,n){if(bars.length<n)return null;const [low,high]=range(bars,n);return high>low?100*(bars.at(-1).close-low)/(high-low):null;}
function atr(bars,n){return mean(bars.slice(-n).map((b,i)=>{const close=bars.at(i-n-1).close;return Math.max(b.high-b.low,Math.abs(b.high-close),Math.abs(b.low-close));}));}
export function scanSetups(bars,{ids=priceProfiles.map(p=>p.id),mode='focused',lookback=1}={}){
 const signals=[], seen=new Set(), refined=mode==='focused';
 const latest=bars.at(-1), adv20=avg(bars,20,'volume'), precedingVol=avg(bars.slice(0,-1),20,'volume');
 const indicators={close:latest?.close??null,adv20,sma50:avg(bars,50),sma200:avg(bars,200),atr14:bars.length>=15?atr(bars,14):null,rvol:precedingVol>0&&Number.isFinite(latest?.volume)?latest.volume/precedingVol:null};
 const needs={engulfing:refined?11:3,pin:refined?11:3,sweep:11,force:4,inside:3,pullback:refined?50:21,base:refined?200:21,consolidation:refined?41:21,explosive:21,mvr:50,smr:20,bmr:refined?127:20,capitulation:refined?261:11};
 const unavailable=ids.filter(id=>bars.length<needs[id]||refined&&(['base','explosive'].includes(id)&&(avg(bars,20,'volume')===null||avg(bars.slice(0,-1),20,'volume')===null)||id==='mvr'&&avg(bars,50,'volume')===null));
 for(let offset=0;offset<lookback&&bars.length-offset>=3;offset++){
  const seq=bars.slice(0,bars.length-offset), last=seq.at(-1), prev=seq.at(-2), prior=seq.slice(0,-1);
  const active=id=>ids.includes(id)&&!unavailable.includes(id)&&seq.length>=needs[id];
  const add=(id,bull,level,reason,name)=>{const key=`${id}:${bull}`;if(!seen.has(key)){seen.add(key);const p=priceProfiles.find(p=>p.id===id);signals.push({profile:id,kind:p.family==='PAM'?'PAM':'Technical',name:name??p.name,direction:bull?'Bullish':'Bearish',level,date:last.date,reason});}};
  const [lo,hi]=range(prior,20), span=last.high-last.low, bull=last.close>last.open, bear=last.close<last.open;
  const [support,resistance]=range(prior,10);
  if(active('engulfing')){
   if(bull&&prev.close<prev.open&&last.open<=prev.close&&last.close>=prev.open&&(!refined||last.low<=support))add('engulfing',true,prev.open,'Bullish body engulfs the prior bearish body');
   if(bear&&prev.close>prev.open&&last.open>=prev.close&&last.close<=prev.open&&(!refined||last.high>=resistance))add('engulfing',false,prev.open,'Bearish body engulfs the prior bullish body');
  }
  if(active('pin')&&span>0){
   if((Math.min(last.open,last.close)-last.low)/span>=2/3&&(!refined||last.low<=support))add('pin',true,last.high,'Lower wick spans at least two thirds of the bar');
   if((last.high-Math.max(last.open,last.close))/span>=2/3&&(!refined||last.high>=resistance))add('pin',false,last.low,'Upper wick spans at least two thirds of the bar');
  }
  if(active('sweep')||active('force')||active('inside')||active('pullback')){
   const lookup={'False Top':'sweep','False Bottom':'sweep','Force Strike':'force','Inside Bar Break':'inside','Pullback':'pullback'};
   for(const hit of priceScan(seq)){const id=lookup[hit.name];if(id&&active(id))add(id,hit.direction==='Bullish',hit.level,`Completed ${hit.name.toLowerCase()} price rule`,hit.name);}
  }
  if(!refined){
   const [l,h]=range(prior,10);
   if(active('sweep')&&last.low<l)add('sweep',true,l,'10-session low probed','False Bottom');
   if(active('sweep')&&last.high>h)add('sweep',false,h,'10-session high probed','False Top');
   const mother=seq.at(-3), inside=prev.high<=mother.high&&prev.low>=mother.low;
   if(active('inside')&&inside&&last.high>mother.high)add('inside',true,mother.high,'Inside range probed','Inside Bar Break');
   if(active('inside')&&inside&&last.low<mother.low)add('inside',false,mother.low,'Inside range probed','Inside Bar Break');
   if(active('force')){
    const w=seq.slice(-6);
    for(let i=0;i<w.length-2;i++){const m=w[i], b=w[i+1], later=w.slice(i+2);if(b.high<=m.high&&b.low>=m.low){if(later.some(x=>x.low<m.low))add('force',true,m.low,'Inside-bar range swept');if(later.some(x=>x.high>m.high))add('force',false,m.high,'Inside-bar range swept');}}
   }
  }
  const s20=avg(seq,20), s50=avg(seq,50), s150=avg(seq,150), s200=avg(seq,200);
  if(!refined&&active('pullback')&&s20){if(last.low<=s20&&bull)add('pullback',true,s20,'Bullish candle at SMA20','Pullback');if(last.high>=s20&&bear)add('pullback',false,s20,'Bearish candle at SMA20','Pullback');}
  if(['base','consolidation','explosive'].some(active)){
   const current=atr(prior,10), contraction=prior.length>=40&&current<atr(prior.slice(0,-10),20)*.85, volume=avg(prior,20,'volume');
   for(const long of [true,false]){
    const level=long?hi:lo, near=long?last.high>=hi*.99:last.low<=lo*1.01, broke=long?last.close>hi:last.close<lo;
    if(long&&active('base')&&(refined?broke&&contraction&&s50>s150&&s150>s200&&volume>=200000&&last.close>=10:near))add('base',true,level,refined?'Range break, contraction, SMA alignment and liquidity':'Near a 20-session high');
    if(active('consolidation')&&(refined?broke&&contraction:near))add('consolidation',long,level,refined?'Range break after ATR contraction':'Near a 20-session range edge');
    if(active('explosive')&&(refined?broke&&volume>0&&last.volume>=1.5*volume&&span>=1.5*current:near||span>=1.5*current))add('explosive',long,level,refined?'Range expansion and ≥1.5× prior-average volume':near?'Near a 20-session range edge':'Unusually wide daily range');
   }
  }
  if(active('mvr')&&last.close>s50){
   const history=seq.slice(-50), vols=history.every(b=>Number.isFinite(b.volume));let total=0;
   const obv=vols?history.map((b,i)=>total+=i?Math.sign(b.close-history[i-1].close)*b.volume:0):[];
   const rising=range(prior.slice(-10),5)[0]>range(prior.slice(-10,-5),5)[0];
   if(!refined||bull&&rising&&obv.length&&obv.at(-1)>ema(obv,20))add('mvr',true,s50,refined?'Above SMA50, higher lows and OBV above EMA20':'Close above SMA50');
  }
  if(active('smr')||active('bmr')){
   const closes=seq.slice(-20).map(b=>b.close), sigma=Math.sqrt(mean(closes.map(v=>(v-s20)**2))), center=ema(seq.slice(-60).map(b=>b.close),20);
   const stochs=[-2,-1,0].map(i=>oscillator(i?seq.slice(0,i):seq,5)), stoch=stochs.every(Number.isFinite)?mean(stochs):null;
   const [sixLo,sixHi]=range(prior,126);
   for(const long of [true,false]){
    const edge=(long?-2:2)*sigma, reaches=(v)=>long?last.low<=v:last.high>=v;
    const extreme=stoch!==null&&(long?stoch<=20:stoch>=80);
    if(active('smr')&&(refined?extreme&&reaches(center+edge)&&(long?bull:bear):extreme||reaches(center+edge)))add('smr',long,center+edge,refined?'EMA-centered band touch + stochastic extreme + reversal candle':'Stochastic extreme or EMA-centered band touch');
    const wick=long?Math.min(last.open,last.close)-last.low:last.high-Math.max(last.open,last.close);
    if(active('bmr')&&reaches(s20+edge)&&(!refined||span>0&&wick/span>=2/3&&(long?last.low<sixLo:last.high>sixHi)))add('bmr',long,s20+edge,refined?'Band pierce, 2/3 rejection wick and six-month extreme':'Standard Bollinger Band touched');
   }
  }
  if(active('capitulation')){
   const short=oscillator(prior,10), long=oscillator(prior,260);
   const soldier=prev.close<prev.open&&bull&&last.open>prev.close&&last.open<prev.open&&last.close>prev.open;
   if(short!==null&&short<20&&(!refined||long!==null&&long<20&&soldier))add('capitulation',true,prev.low,refined?'Prior Williams %R below −80 (10/260) plus two-candle reversal':'Prior 10-session Williams %R below −80');
  }
 }
 return {signals,unavailable,indicators};
}

// Compare the same completed dates; never silently bridge gaps with a mismatched close.
export function scanContext(bars,benchmark=[]){
 const last=bars.at(-1), prior=bars.at(-21), index=benchmark.at(-1);
 const base=prior&&benchmark.find(b=>b.date===prior.date);
 const ret20=prior?(last.close/prior.close-1)*100:null;
 const aligned=Boolean(last&&index?.date===last.date);
 const relative20=aligned&&base?(last.close/prior.close/(index.close/base.close)-1)*100:null;
 const sma50=aligned?avg(benchmark,50):null, sma200=aligned?avg(benchmark,200):null;
 const regime=sma50&&sma200?(index.close>sma50&&sma50>sma200?'bull':index.close<sma50&&sma50<sma200?'bear':'mixed'):null;
 return {ret20,relative20,regime,benchmarkDate:index?.date??null,highDistance252:bars.length>=252?(1-last.close/range(bars,252)[1])*100:null};
}
export function scanFundamentals(f,now=Date.now()){
 const rows=(f.statements?.annual?.revenue??[]).filter(p=>typeof p.end==='string'&&Number.isFinite(p.value)).sort((a,b)=>a.end.localeCompare(b.end));
 const latest=rows.at(-1), previous=rows.at(-2), stamp=Date.parse(f.statementsAsOf??f.asOf);
 return {source:f.source,asOf:f.statementsAsOf??f.asOf??null,fiscalEnd:latest?.end??null,
  stale:!Number.isFinite(stamp)||now-stamp>14*86400000,
  revenueGrowth:previous?.value>0?(latest.value/previous.value-1)*100:null};
}
const orderMetric={relative:r=>r.price?.context?.relative20,volume:r=>r.price?.indicators?.rvol,revenue:r=>r.fundamentals?.stale?null:r.fundamentals?.revenueGrowth,
 recent:r=>r.price?.signals?.reduce((max,s)=>Math.max(max,Date.parse(s.date)),0)||null};
export function rankScanResults(rows,sort){
 if(!Object.hasOwn(orderMetric,sort))return rows;
 const get=orderMetric[sort];
 const rank=r=>get(r)??-Infinity;
 return [...rows].sort((a,b)=>rank(b)-rank(a)||a.symbol.localeCompare(b.symbol));
}

export function combineSymbols(groups,mode='any'){
 return groups.length?[...new Set(groups.flat())].filter(s=>mode==='any'||groups.every(g=>g.includes(s))):[];
}
export function selectScanResults(rows,{kind='price',profiles:ids=[],join='any',direction='any',sector='',minPrice=0,minVolume=0,minDollar=0,minRvol='',minRelative='',maxHighDistance='',regime='',minGrowth='',benchmark=false,fundamentals=false,marketOnly=false,show='matches'}={},metadata=new Map()){
 return rows.filter(row=>{
  if(sector&&metadata.get(row.symbol)?.[2]!==sector)return false;
  const {price,options}=row;
  const signals=(price?.signals??[]).filter(h=>(!ids.length||ids.includes(h.profile))&&(direction==='any'||h.direction===direction));
  const liquidity=options?.near>0&&options.source!=='Simulated'&&!options.stale;
  const priceMatch=signals.length>0&&(join!=='all'||!ids.length||ids.every(id=>signals.some(h=>h.profile===id)));
  const context=price?.context, fund=row.fundamentals;
  const broken=Boolean(benchmark&&price&&(context?.relative20==null||!context?.regime)||fundamentals&&(!fund||fund.error||fund.stale||fund.revenueGrowth==null)||row.error||price?.error||options?.error||price?.unavailable?.length||price?.stale||options?.stale);
  if(show==='issues')return broken;
  if(show==='all')return true;
  const stats=price?.indicators;
  if(minPrice&&!(stats?.close>=minPrice)||minVolume&&!(stats?.adv20>=minVolume))return false;
  const meets=(input,value,comparison=(a,b)=>a>=b)=>input===''||Number.isFinite(value)&&comparison(value,+input);
  if(minDollar&&!(stats?.close*stats?.adv20>=minDollar)||!meets(minRvol,stats?.rvol)||!meets(minRelative,context?.relative20)||
     !meets(maxHighDistance,context?.highDistance252,(a,b)=>a<=b)||regime&&context?.regime!==regime||
     !meets(minGrowth,fund?.stale?null:fund?.revenueGrowth)||marketOnly&&price?.stale)return false;
  return kind==='options'?liquidity:kind==='both'?(join==='all'?priceMatch&&liquidity:priceMatch||liquidity):priceMatch;
 });
}
