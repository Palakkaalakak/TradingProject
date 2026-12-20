export const accents=Object.freeze({green:'Green',blue:'Blue',violet:'Violet',amber:'Amber'});
export const DAY = 86400000;
export const entryDimensions={sector:'Company sector (entered)',industry:'Company industry (entered)',companyType:'Security type',exchange:'Exchange',catalyst:'Catalyst (entered)',conditions:'Conditions (entered)',weekdayNY:'Entry weekday (New York)',timeNY:'Entry time band (New York)',symbolMove:'Stock / underlying move',benchmarkMove:'SPY benchmark move',marketQuality:'Entry snapshot data status'};
const moveBucket=v=>!Number.isFinite(v)?null:v<=-1?'Down ≥1%':v<-.25?'Down 0.25–1%':v<=.25?'Within ±0.25%':v<1?'Up 0.25–1%':'Up ≥1%';
export function entryGroups(snapshot,key){
 const {labels,company,market,timeNY,weekdayNY}=snapshot??{};
 const move=q=>{
  const bucket=moveBucket(q?.changePct);
  return bucket&&['live','delayed','simulated'].includes(q.status)?`${bucket} · ${q.status==='simulated'?'Simulated reference':q.source==='IBKR'?'IBKR '+q.status:'Tradier delayed'}`:null;
 };
 const single={sector:labels?.sector?.toLowerCase(),industry:labels?.industry?.toLowerCase(),companyType:company?.type,exchange:company?.exchange,catalyst:labels?.catalyst?.toLowerCase(),weekdayNY,timeNY:timeNY&&(timeNY<'09:30'?'Before 9:30':timeNY<'12:00'?'9:30–noon':timeNY<'16:00'?'Noon–4 PM':'4 PM or later'),symbolMove:move(market?.security),benchmarkMove:move(market?.benchmarks?.find(q=>q.symbol==='SPY')),marketQuality:market?.status};
 return key==='conditions'?(labels?.conditions?.length?labels.conditions:['Not captured']):[single[key]||'Not captured'];
}
export const presets = {
 'Jade Lizard': ['P:-1:-1','C:1:-1','C:2:1'],
 'Iron Condor': ['P:-2:1','P:-1:-1','C:1:-1','C:2:1'],
 'Bull Call Spread': ['C:0:1','C:1:-1'], 'Bear Put Spread': ['P:0:1','P:-1:-1'],
 'Bull Put Spread': ['P:-1:-1','P:-2:1'], 'Bear Call Spread': ['C:1:-1','C:2:1'],
 'Iron Butterfly': ['P:-1:1','P:0:-1','C:0:-1','C:1:1'], 'Reverse Iron Condor': ['P:-2:-1','P:-1:1','C:1:1','C:2:-1'],
 'Call Butterfly': ['C:-1:1','C:0:-2','C:1:1'], 'Put Butterfly': ['P:-1:1','P:0:-2','P:1:1'],
 'Call Condor': ['C:-2:1','C:-1:-1','C:1:-1','C:2:1'], 'Put Condor': ['P:-2:1','P:-1:-1','P:1:-1','P:2:1'],
 'Long Straddle': ['P:0:1','C:0:1'], 'Short Straddle': ['P:0:-1','C:0:-1'],
 'Long Strangle': ['P:-1:1','C:1:1'], 'Short Strangle': ['P:-1:-1','C:1:-1'],
 'Call Calendar': ['C:0:-1','C:0:1:1'], 'Put Calendar': ['P:0:-1','P:0:1:1'],
 'Call Diagonal': ['C:1:-1','C:0:1:1'], 'Put Diagonal': ['P:-1:-1','P:0:1:1'],
 'Call Ratio Spread': ['C:0:1','C:1:-2'], 'Put Ratio Spread': ['P:0:1','P:-1:-2'],
 'Call Backspread': ['C:0:-1','C:1:2'], 'Put Backspread': ['P:0:-1','P:-1:2'],
 'Long Call': ['C:0:1'], 'Long Put': ['P:0:1'], 'Short Call': ['C:0:-1'], 'Short Put': ['P:0:-1'],
 'Cash-Secured Put': ['P:-1:-1'], 'Covered Call': ['S:0:1','C:1:-1'],
 'Protective Put': ['S:0:1','P:-1:1'], Collar: ['S:0:1','P:-1:1','C:1:-1'],
 'Synthetic Long': ['C:0:1','P:0:-1'], 'Synthetic Short': ['C:0:-1','P:0:1'], 'Custom Legs': []
};
export const money = n => n == null ? '—' : !Number.isFinite(n) ? 'Unbounded' : new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n);
export const mid = o => o.bid > 0 && o.ask >= o.bid ? (o.bid+o.ask)/2 : o.last > 0 ? o.last : null;
export const intrinsic = (right,s,k) => right==='S'?s:Math.max(0,right==='C'?s-k:k-s);
function cdf(x){const t=1/(1+.2316419*Math.abs(x)); const y=1-Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429)))); return x<0?1-y:y;}
export function model(right,s,k,t,iv){if(right==='S'||t<=0||s===0)return intrinsic(right,s,k); const v=Math.max(.005,iv)*Math.sqrt(t/365), disc=k*Math.exp(-.04*t/365), d1=Math.log(s/disc)/v+v/2,d2=d1-v; return Math.max(0,right==='C'?s*cdf(d1)-disc*cdf(d2):disc*cdf(-d2)-s*cdf(-d1));}
const exchangeZone = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'shortOffset'});
const expirationCache=new Map();
export function expirationTime(expiry){
 if(expirationCache.has(expiry))return expirationCache.get(expiry);
 const utc=Date.parse(expiry+'T16:00:00Z');if(!Number.isFinite(utc))return NaN;
 const offset=Number(exchangeZone.formatToParts(utc).find(p=>p.type==='timeZoneName').value.replace('GMT',''));
 const time=utc-offset*3600000;
 if(expirationCache.size>=512)expirationCache.delete(expirationCache.keys().next().value);
 expirationCache.set(expiry,time);return time;
}
export function dte(expiry, now=Date.now()){return Math.max(0,(expirationTime(expiry)-now)/DAY);}
export function pnl(legs, price, days=null, shift=0, now=Date.now()){
 return legs.reduce((sum,l)=>sum+l.qty*l.multiplier*((days===null?intrinsic(l.right,price,l.strike):model(l.right,price,l.strike,dte(l.expiry,now)-days,Math.max(.005,(l.iv??.25)+shift)))-l.premium),0);
}
export function profile(legs){
 if(!legs.length||legs.some(x=>x.premium===null)) return {profit:null,loss:null,breaks:[],cost:null};
 const cost=legs.reduce((a,l)=>a+l.qty*l.multiplier*l.premium,0);
 if(new Set(legs.filter(l=>l.right!=='S').map(l=>l.expiry)).size>1)return {profit:null,loss:null,breaks:[],cost};
 const xs=[0,...new Set(legs.filter(l=>l.right!=='S').map(l=>l.strike).sort((a,b)=>a-b))];
 const ys=xs.map(x=>pnl(legs,x)), breaks=[];
 const slope=legs.filter(l=>l.right!=='P').reduce((v,l)=>v+l.qty*l.multiplier,0);
 xs.forEach((x,i)=>{if(ys[i]===0)breaks.push(x);if(i&&ys[i]*ys[i-1]<0)breaks.push(xs[i-1]-ys[i-1]*(x-xs[i-1])/(ys[i]-ys[i-1]));});
 if(slope && ys.at(-1)*slope<0)breaks.push(xs.at(-1)-ys.at(-1)/slope);
 return {profit:slope>0?Infinity:Math.max(0,...ys),loss:slope<0?Infinity:Math.max(0,-Math.min(...ys)),breaks,cost};
}
export function createSpread(name,chains,spot,target=spot,width=5){
 const recipe=presets[name]; if(!recipe||!chains[0])return [];
 const used=new Set(), selected=[];
 const result=recipe.map((code,index)=>({code,index})).sort((a,b)=>Math.abs(+a.code.split(':')[1])-Math.abs(+b.code.split(':')[1])).map(({code,index})=>{
  const [right,n,q,i]=code.split(':'); const offset=+n,qty=+q;
  if(right==='S') return {index,leg:{right,strike:0,expiry:'',premium:spot,qty,multiplier:100}};
  const chain=chains[+(i||0)]; if(!chain)throw Error('This spread requires a later expiration.');
  const rows=chain.rows.filter(o=>o.right===right&&o.multiplier===100&&mid(o)!==null).sort((a,b)=>a.strike-b.strike);
  const calendar=name.endsWith('Calendar')&&i;
  const center=[...rows].sort((a,b)=>Math.abs(a.strike-target)-Math.abs(b.strike-target))[0]?.strike;
  const pick=rows.filter(o=>(!offset||Math.sign(o.strike-center)===Math.sign(offset))&&(!calendar||o.strike===selected[0]?.strike)&&!used.has(o.id)&&selected.filter(p=>p.expiry===chain.expiry).every(p=>p.offset===offset||Math.sign(o.strike-p.strike)===Math.sign(offset-p.offset))).sort((a,b)=>Math.abs(a.strike-(center+offset*width))-Math.abs(b.strike-(center+offset*width)))[0];
  if(!pick)throw Error('Not enough compatible priced strikes. Try another expiration or build manually.');
  used.add(pick.id); selected.push({...pick,offset}); return {index,leg:{...pick,qty,premium:mid(pick)}};
 });
 return result.sort((a,b)=>a.index-b.index).map(x=>x.leg);
}
// Independent binary outcomes and a fixed fraction of current equity. Stress is not a forecast.
export function tradeExpectancy({winRate,winR,lossR,costR,risk,losses}){
 if(![winRate,winR,lossR,costR,risk,losses].every(Number.isFinite)||winRate<0||winRate>100||winR<=0||lossR<=0||costR<0||risk<=0||risk>100||!Number.isInteger(losses)||losses<1||losses>100||risk*(lossR+costR)>100)
  throw Error('Check assumptions: the modeled loss plus costs may not exceed 100% of equity per trade.');
 const p=winRate/100, expectedR=p*winR-(1-p)*lossR-costR;
 return {expectedR,breakEven:(lossR+costR)/(winR+lossR)*100,drawdown:(1-(1-risk/100*(lossR+costR))**losses)*100};
}
export function sizeTrade({equity,risk,unitRisk,fee=0,cap=equity,reserve=0}){
 if(!(unitRisk>0&&Number.isFinite(unitRisk)))return 0;
 return Math.max(0,Math.floor(Math.min(equity*risk/100/(unitRisk+fee),reserve>0?cap/(reserve+fee):Infinity)));
}
// Planned risk includes one entry and one exit fee; the stop does not guarantee the fill.
export function stockSizing({side,price,stop,target,equity,risk,allocation,fee,unitRiskOverride,quantityOverride}){
 const validStop=stop>0&&(side==='Short'?stop>price:stop<price);
 const validTarget=!target||target>0&&(side==='Short'?target<price:target>price);
 const unitRisk=unitRiskOverride>0?unitRiskOverride:validStop?Math.abs(price-stop):null;
 const cap=equity*allocation/100-2*fee, budget=equity*risk/100-2*fee;
 const auto=price>0&&cap>0&&budget>0?sizeTrade({equity:budget,risk:100,unitRisk,cap,reserve:price}):0;
 const quantity=quantityOverride||auto, exposure=quantity*price;
 return {auto,quantity,unitRisk,validStop,validTarget,exposure,plannedLoss:unitRisk&&quantity?unitRisk*quantity+2*fee:null,
  rewardR:validStop&&target&&validTarget?Math.abs(target-price)/Math.abs(price-stop):null};
}
export function backfill(plan,bars){
 let entry=null;
 for(const b of [...bars].sort((a,b)=>a.date.localeCompare(b.date))){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||b.date<plan.from||![b.open,b.high,b.low,b.close].every(n=>Number.isFinite(n)&&n>0)||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close))continue;
  const long=plan.side==='long';
  if(entry){const stop=long?b.low<=plan.stop:b.high>=plan.stop, target=long?b.high>=plan.target:b.low<=plan.target;
   if(stop||target){const barrier=stop?plan.stop:plan.target;const gap=stop?(long?b.open<=barrier:b.open>=barrier):(long?b.open>=barrier:b.open<=barrier);
    return {entry,exit:{date:b.date,price:gap?b.open:barrier,reason:stop?'Stop':'Target'},ambiguous:stop&&target};}
  }else if(long?b.low<=plan.entry:b.high>=plan.entry){entry={date:b.date,price:long?Math.min(b.open,plan.entry):Math.max(b.open,plan.entry)};}
 }
 return {entry,exit:null,ambiguous:false};
}
