import {DAY,dte,model,mid} from '../public/engine.js';
export const watch = {SPY:['SPDR S&P 500 ETF',592.74,.84],QQQ:['Invesco QQQ Trust',515.32,1.12],NVDA:['NVIDIA Corp.',138.27,2.34],AAPL:['Apple Inc.',232.48,-.38],TSLA:['Tesla Inc.',348.16,1.62],IWM:['iShares Russell 2000',224.73,-.22],MSFT:['Microsoft Corp.',428.31,.45],AMD:['Advanced Micro Devices',145.61,-1.06]};

const benchmarks=['SPY','QQQ','IWM'];
const quoteFields=['last','previousClose','changePct','open','high','low','bid','ask','volume','averageVolume','week52High','week52Low'];
const unavailable='IB bridge is unavailable. Start Trading on the PC running IB Gateway or TWS.';
export const hasIB=env=>Boolean(/^\d{1,5}$/.test(env?.IB_BRIDGE_PORT??'')&&env?.IB_BRIDGE_SECRET);
function observedQuote(q,symbol,entryTime){
 // Prefer the exchange trade timestamp; without it a server receipt is not evidence of a trade time.
 const timestamp=q?.tradeTime, observedAt=timestamp>0?new Date(timestamp).toISOString():null;
 const status=timestamp>entryTime?'after-entry':!(q?.last>0)||!timestamp?'missing':
  entryTime-timestamp>1800000?'stale':q.dataType?.toLowerCase()||'missing';
 return {symbol,status,observedAt,source:'IBKR',...Object.fromEntries(quoteFields.map(key=>[key,status==='after-entry'?null:q?.[key]??null]))};
}
function expiries(now){const day=new Date(now);return Array.from({length:12},(_,i)=>new Date(now+DAY*((5-day.getUTCDay()+7)%7+7*(i+1))).toISOString().slice(0,10));}
export function simulated(symbol,expiry,now=Date.now()){
 const meta=watch[symbol]; if(!meta)throw Error('No demo chain for this symbol. Connect IB for additional symbols.');
 const [,spot,change]=meta, dates=expiries(now); expiry||=dates[3]; if(!dates.includes(expiry))throw Error('Expiration unavailable.');
 const step=spot>200?5:2.5, center=Math.round(spot/step)*step;
 const rows=Array.from({length:41},(_,i)=>center+(i-20)*step).filter(k=>k>0).flatMap(strike=>['C','P'].map(right=>{
  const iv=.16+Math.abs(strike-spot)/spot*.22+(right==='P'?.012:0), price=model(right,spot,strike,dte(expiry,now),iv), spread=.06+price*.016;
  return {id:`${symbol}-${expiry}-${strike}-${right}`,expiry,strike,right,bid:+Math.max(.01,price-spread/2).toFixed(2),ask:+Math.max(.02,price+spread/2).toFixed(2),last:+Math.max(.01,price).toFixed(2),iv,multiplier:100,oi:Math.round(8500/(1+Math.abs(strike-center)/step)),source:'Simulated'};
 }));
 return {symbol,spot,change,dates,expiry,rows,source:'Simulated',asOf:new Date(now).toISOString()};
}

export function marketClient({fetcher=(...args)=>fetch(...args),now=()=>Date.now(),pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 async function get(env,path,params={},timeout=3000){
  if(!hasIB(env))throw Error(unavailable);
  let response;
  try{response=await fetcher(`http://127.0.0.1:${env.IB_BRIDGE_PORT}/${path}?${new URLSearchParams(params)}`,{
   headers:{Authorization:`Bearer ${env.IB_BRIDGE_SECRET}`},signal:AbortSignal.timeout(timeout),redirect:'error'
  });}catch{throw Error(unavailable);}
  const data=await response.json();
  if(!response.ok)throw Object.assign(Error(data.error||unavailable),{providerStatus:response.status});
  return data;
 }
 const demoCache=new Map();
 async function chain(env,symbol,expiry,{demo=false,focus=false,start,anchor,scan=false}={}){
  if(demo){
   const key=`${symbol}/${expiry||''}`, prior=demoCache.get(key);
   if(prior&&now()-prior.time<60000)return {...prior.data,cache:'hit'};
   const data=simulated(symbol,expiry,now());
   if(demoCache.size>=64)demoCache.delete(demoCache.keys().next().value);
   demoCache.set(key,{time:now(),data});return {...data,cache:'miss',priced:data.rows.length};
  }
  const data=await get(env,'chain',{symbol,...(expiry?{expiry}:{}),...(start!=null?{start}:{}),...(anchor!=null?{anchor}:{}),focus:Number(focus),scan:Number(scan)},34000);
  return {...data,priced:data.rows.filter(o=>mid(o)!==null).length};
 }
 return {chain,
  async scanChain(env,symbol,expiry,demo){
   let result=await chain(env,symbol,expiry,{demo,scan:true});
   for(let i=0;!demo&&i<6&&result.rows.filter(row=>row.delta!=null&&row.bid>0&&row.ask>=row.bid).length<4;i++){
    await pause(400);result=await chain(env,symbol,result.expiry,{start:result.start,scan:true});
   }
   if(!demo&&!(result.spot>0))throw Error('IB has not provided an underlying price.');
   return result;
  },
  async market(env,demo=false){
   const [status,quotes]=await Promise.all([get(env,'status',{},1000).catch(()=>({connected:false,status:hasIB(env)?'Disconnected':'Unavailable'})),
    demo?{}:get(env,'quotes',{symbols:Object.keys(watch).join(','),cached:1},1000).catch(()=>({}))]);
   return {ib:status,watch:Object.fromEntries(Object.entries(watch).map(([s,[name,demoPrice,demoChange]])=>{
    const q=quotes[s];return [s,demo?[name,demoPrice,demoChange,'Simulated']:[q?.name||name,q?.spot??null,q?.changePct??null,q?.dataType]];
   }))};
  },
  async entryQuotes(env,symbol,effective,demo=false){
   if(demo){
    const reference=s=>Object.hasOwn(watch,s)?{symbol:s,status:'simulated',last:watch[s][1],changePct:watch[s][2]}:{symbol:s,status:'missing'};
    return {source:'Simulated reference',security:reference(symbol),benchmarks:benchmarks.map(reference),company:Object.hasOwn(watch,symbol)?{name:watch[symbol][0],source:'Demo reference'}:null};
   }
   const quotes=await get(env,'quotes',{symbols:[...new Set([symbol,...benchmarks])].join(',')},2000);
   const q=quotes[symbol], at=Date.parse(effective);
   return {source:'IBKR',security:observedQuote(q,symbol,at),benchmarks:benchmarks.map(s=>observedQuote(quotes[s],s,at)),
    company:q?{name:q.name||null,type:'stock',exchange:q.exchange||null,source:'IBKR'}:null};
  },
  history:(env,symbol,start,end)=>get(env,'history',{symbol,start,end},24000),
  fundamentals:(env,symbol)=>get(env,'fundamentals',{symbol},14000)
 };
}
