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
 ['smr','Slingshot Mean Reversion (SMR)','Stock',stock,'the-slingshot-mean-reversion-smr-strategy','Recent EMA-centered Bollinger touch and Full %K / %D confirmation','Confirm strong support/resistance, trend and entry placement.'],
 ['bmr','Bollinger Mean Reversion (BMR)','Stock',stock,'the-bmr-strategy-methodology-and-expectancy','Band pierce, 2/3 wick and a six-month extreme','Confirm oscillator divergence, steepness and SPY regime; this is not full BMR validation.'],
 ['capitulation','Capitulation','Stock',stock,'capitulation-trading-and-the-course-closing-filters','10/260-session Williams %R extremes and one-white-soldier proxy','Check SPY above EMA20, the downtrend and room to the averages.'],
 ['engulfing','Engulfing Reversal','Stock',stock,'bullish-and-bearish-engulfing-patterns','Engulfing body at a recent range extreme','Confirm meaningful support or resistance and the broader trend.'],
 ['pin','Pin Bar Rejection','Stock',stock,'the-pin-bar-bullish-and-bearish','Dominant rejection wick at a recent range extreme','Confirm the level and do not treat the wick alone as a trigger.'],
 ['inside-ready','Inside Bar Watch','PAM',pam,'inside-bar-break-ibb-a-non-manipulation-fractal-continuation-strategy','Directional four-bar trend and inside bar; break not confirmed','Watch the mother bar boundary; a setup is not a fill.'],
 ['flush','Flush Reversal','PAM',pam,'part-four-majority-flush-and-the-ur1dr1-reversal-structures','Wide ATR flush, directional slope and a rejection close','Confirm meaningful support or resistance. Near-SMA200 evidence uses a quarter ATR buffer.'],
 ['channel','Channel Continuation','PAM',pam,'trend-continuation-strategy-one-uc1-and-dc1','Directional SMA20/50 flow and an execution candle near the averages','Review divergence, room to the next level and the intended chart timeframe.'],
 ['swing','Confirmed Swing Pivot','PAM',pam,'part-four-majority-flush-and-the-ur1dr1-reversal-structures','Three completed sessions on each side of the pivot','The signal is dated on confirmation, three sessions after the pivot.'],
 ['impulse-ema','Impulse Pullback · EMA Cross','Stock',stock,'trend-continuation-versus-counter-trend-setups','6/18 EMA cross with trend alignment and recent MACD confirmation','Review price structure and the planned trigger.'],
 ['impulse-macd','Impulse Pullback · MACD Cross','Stock',stock,'trend-continuation-versus-counter-trend-setups','MACD histogram cross with aligned 18/50/100/200 EMAs','Review price structure and the planned trigger.'],
 ['base-ready','Breakout Base Watch','Stock',stock,'the-breakout-within-base-strategy--formal-rules','Trend template with rising SMA200 and position in the annual range','This is a trend prefilter, not a confirmed base or breakout.'],
 ['options','Options liquidity shortlist','Options',options,'part-vii--entry-criteria-trade-management--scanning-for-trades','Usable quotes and open interest; Iron Condor / Jade Lizard previews','Check earnings, IV rank, collateral, assignment and actual fills.']
].map(([id,name,family,file,anchor,rule,review])=>({id,name,family,url:sourceLink(file,anchor),rule,review}));
export const priceProfiles=profiles.filter(p=>p.family!=='Options');
const phaseByProfile={'inside-ready':'Watch','base-ready':'Watch',swing:'Structure'};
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
function emaSeries(xs,n){
 let previous;
 return xs.map(x=>Number.isFinite(x)?previous=previous==null?x:previous+(x-previous)*2/(n+1):null);
}
const slope=xs=>xs.reduce((sum,x,i)=>sum+(i-(xs.length-1)/2)*x,0);
const crossed=(xs,i,n,long)=>{
 const sign=long?1:-1;
 for(let j=i;j>i-n&&j>0;j--)if(sign*xs[j]>0&&sign*xs[j-1]<=0)return true;
 return false;
};
function range(bars,n){const w=bars.slice(-n);return [ext(w,'low',Math.min),ext(w,'high',Math.max)];}
function oscillator(bars,n){if(bars.length<n)return null;const [low,high]=range(bars,n);return high>low?100*(bars.at(-1).close-low)/(high-low):null;}
function atr(bars,n){return mean(bars.slice(-n).map((b,i)=>{const close=bars.at(i-n-1).close;return Math.max(b.high-b.low,Math.abs(b.high-close),Math.abs(b.low-close));}));}
export function scanSetups(bars,{ids=priceProfiles.map(p=>p.id),mode='focused',lookback=1}={}){
 const signals=[], seen=new Set(), refined=mode==='focused';
 const latest=bars.at(-1), adv20=avg(bars,20,'volume'), precedingVol=avg(bars.slice(0,-1),20,'volume');
 const indicators={close:latest?.close??null,adv20,sma50:avg(bars,50),sma200:avg(bars,200),atr14:bars.length>=15?atr(bars,14):null,rvol:precedingVol>0&&Number.isFinite(latest?.volume)?latest.volume/precedingVol:null};
 const needs={engulfing:refined?11:3,pin:refined?11:3,sweep:11,force:4,inside:3,pullback:refined?153:21,base:refined?200:21,consolidation:refined?41:21,explosive:21,mvr:50,smr:20,bmr:refined?127:20,capitulation:refined?261:11,'inside-ready':53,flush:21,channel:55,swing:7,'impulse-ema':215,'impulse-macd':202,'base-ready':365};
 const unavailable=ids.filter(id=>bars.length<needs[id]||refined&&(['base','explosive'].includes(id)&&(avg(bars,20,'volume')===null||avg(bars.slice(0,-1),20,'volume')===null)||id==='mvr'&&avg(bars,50,'volume')===null||refined&&id==='smr'&&avg(bars,60,'volume')===null));
 const closes=bars.map(b=>b.close), emaByPeriod=new Map();
 const em=n=>{if(!emaByPeriod.has(n))emaByPeriod.set(n,emaSeries(closes,n));return emaByPeriod.get(n);};
 const impulse=ids.some(id=>id.startsWith('impulse-')&&!unavailable.includes(id));
 const dif=impulse?em(12).map((v,i)=>v-em(26)[i]):[], signal=emaSeries(dif,9), hist=dif.map((v,i)=>v-signal[i]);
 const emaCross=impulse?em(6).map((v,i)=>v-em(18)[i]):[];
 const rawStoch=ids.includes('smr')?bars.map((_,i)=>oscillator(bars.slice(Math.max(0,i-4),i+1),5)):[];
 const fullK=emaSeries(rawStoch,3), fullD=emaSeries(fullK,3);
 const atr20=ids.some(id=>id==='flush'||id==='channel')?emaSeries(bars.map((b,i)=>i?Math.max(b.high-b.low,Math.abs(b.high-bars[i-1].close),Math.abs(b.low-bars[i-1].close)):null),20):[];
 for(let offset=0;offset<lookback&&bars.length-offset>=3;offset++){
  const seq=bars.slice(0,bars.length-offset), last=seq.at(-1), prev=seq.at(-2), prior=seq.slice(0,-1);
  const active=id=>ids.includes(id)&&!unavailable.includes(id)&&seq.length>=needs[id];
  const add=(id,bull,level,reason,name)=>{const key=`${id}:${bull}`;if(!seen.has(key)){seen.add(key);const p=priceProfiles.find(p=>p.id===id);signals.push({profile:id,kind:p.family==='PAM'?'PAM':'Technical',name:name??p.name,direction:bull?'Bullish':'Bearish',level,date:last.date,reason,...(phaseByProfile[id]?{phase:phaseByProfile[id]}:{})});}};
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
  if(active('sweep')||active('force')||active('inside')){
   const lookup={'False Top':'sweep','False Bottom':'sweep','Force Strike':'force','Inside Bar Break':'inside'};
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
  const index=seq.length-1, position=span>0?(last.close-last.low)/span:null;
  if(active('pullback')&&s150!=null){
   for(const long of [true,false]){
    const sign=long?1:-1;
    if(sign*(s50-s150)<=0||sign*(em(20)[index]-em(40)[index])<=0)continue;
    for(const period of [50,100,150,200]){
     const level=avg(seq,period);
     if(level==null||sign*(last.close-level)<=0)continue;
     if([0,1,2,3].some(i=>{const b=seq.at(-1-i), ma=avg(i?seq.slice(0,-i):seq,period);return ma!=null&&sign*(b[long?'low':'high']-ma)<0;})){
      add('pullback',long,level,`SMA${period} touched in the last four sessions and ${long?'recaptured':'rejected'} on the close`);break;
     }
    }
   }
  }
  if(active('base-ready')&&last.close>s50&&s50>s150&&s150>s200){
   const [yearLow,yearHigh]=range(seq,365);
   let rolling=avg(seq.slice(-304,-104),200);
   const trend=[rolling];
   for(let j=seq.length-104;j<seq.length;j++){rolling+=(closes[j]-closes[j-200])/200;trend.push(rolling);}
   const up=slope(trend)>0;
   if(up&&last.close>=1.3*yearLow&&last.close>=.75*yearHigh)add('base-ready',true,s50,'Above stacked SMA50/150/200, rising SMA200, and within the annual range thresholds');
  }
  if(active('swing')){
   const window=seq.slice(-7), pivot=window[3], others=window.filter((_,j)=>j!==3);
   if(others.every(b=>b.high<pivot.high)&&others.some(b=>b.low<pivot.low))add('swing',false,pivot.high,`Swing high on ${pivot.date}, confirmed after three completed bars`);
   if(others.every(b=>b.low>pivot.low)&&others.some(b=>b.high>pivot.high))add('swing',true,pivot.low,`Swing low on ${pivot.date}, confirmed after three completed bars`);
  }
  for(const long of [true,false]){
   const sign=long?1:-1, edge=long?'low':'high', other=long?'high':'low';
   if((active('impulse-ema')||active('impulse-macd'))&&[18,50,100].every((n,j)=>sign*(em(n)[index]-em([50,100,200][j])[index])>0)&&sign*(last[other]-prev[other])<0){
    if(active('impulse-ema')&&crossed(emaCross,index,2,long)&&crossed(hist,index,15,long))add('impulse-ema',long,em(18)[index],'6/18 EMA crossed within two bars; MACD histogram crossed within 15');
    if(active('impulse-macd')&&crossed(hist,index,2,long))add('impulse-macd',long,em(18)[index],'MACD histogram crossed zero within two bars in an aligned EMA trend');
   }
   if(active('inside-ready')&&last.close>2&&prev.high>prev.low&&prev.high>last.high&&prev.low<last.low&&
      (long?(prev.close-prev.low)/(prev.high-prev.low)>=2/3:(prev.close-prev.low)/(prev.high-prev.low)<=1/3)&&
      seq.slice(-4).every((b,j)=>{const ma=avg(seq.slice(0,seq.length-3+j),50);return sign*(b.open-ma)>0&&sign*(b.close-ma)>0;})&&
      seq.slice(-5,-2).filter(b=>sign*(b.open-prev.open)>0).length>=2){
    add('inside-ready',long,prev[other],`Inside bar contained; watch the mother-bar ${long?'high':'low'}`);
   }
   if(position==null||last.close<=2||(long?position<2/3:position>1/3))continue;
   const dailyAtr=atr20[index];
   if(active('flush')&&dailyAtr>0){
    for(let ago=0;ago<=5;ago++){
     const end=seq.length-ago, pivot=seq[end-1], before=seq.slice(end-4,end-1), after=seq.slice(end), wide=seq.slice(end-6,end);
     const flow=slope(seq.slice(end-7,end-1).map(b=>b.close));
     if([...before,...after].every(b=>sign*(pivot[edge]-b[edge])<0)&&ext(wide,'high',Math.max)-ext(wide,'low',Math.min)>=4*dailyAtr&&(!refined||sign*flow<0)){
      const dist=s200==null?null:Math.max(last.low-s200,s200-last.high,0);
      add('flush',long,pivot[edge],`≥4 ATR flush and rejection; pivot ${pivot.date}${dist!=null&&dist<=dailyAtr*.25?' · near SMA200':''}`);break;
     }
    }
   }
   if(active('channel')&&dailyAtr>0&&sign*(s20-s50)>0&&sign*(last[other]-s50)>-.1*dailyAtr&&
      [s20,s50].some(ma=>Math.abs(last[other]-ma)<dailyAtr)&&
      seq.slice(-6).some((b,j)=>{const end=seq.length-5+j, buffer=.1*atr20[end-1];return [20,50].some(n=>{
       const ma=avg(seq.slice(0,end),n);return b.low-buffer<ma&&ma<b.high+buffer;
      });}))add('channel',long,s50,'Aligned SMA20/50, recent average contact and directional execution close');
  }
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
   const [sixLo,sixHi]=range(prior,126);
   for(const long of [true,false]){
    const edge=(long?-2:2)*sigma, reaches=(v)=>long?last.low<=v:last.high>=v;
    if(active('smr')){
     const touch=[0,1,2].map(j=>{const i=index-j, w=closes.slice(Math.max(0,i-19),i+1);if(w.length<20)return null;
      const m=mean(w), band=em(20)[i]+(long?-2:2)*Math.sqrt(mean(w.map(x=>(x-m)**2)));
      return (long?bars[i].low<=band:bars[i].high>=band)?band:null;}).find(Number.isFinite);
     const extreme=[0,1,2].some(j=>[fullK[index-j],fullD[index-j]].some(k=>k!=null&&(long?k<20:k>80)));
     const aligned=fullK[index]!=null&&fullD[index]!=null&&(long?fullK[index]>fullD[index]:fullK[index]<fullD[index]);
     if(refined?last.close>25&&avg(seq,60,'volume')>150000&&touch!=null&&extreme&&aligned:touch!=null||extreme)
      add('smr',long,touch??center+edge,refined?'Recent EMA-centered band touch and stochastic extreme; %K leads %D directionally':'Recent EMA-centered band touch or stochastic extreme');
    }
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
  const broken=Boolean(benchmark&&price&&(context?.relative20==null||!context?.regime)||fundamentals&&(!fund||fund.error||fund.stale||fund.revenueGrowth==null)||row.error||price?.error||options?.error||options?.coverage?.warning||price?.unavailable?.length||price?.stale||options?.stale);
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
