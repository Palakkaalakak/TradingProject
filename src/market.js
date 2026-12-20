import {DAY,dte,model,mid} from '../public/engine.js';
export const watch = {SPY:['SPDR S&P 500 ETF',592.74,.84],QQQ:['Invesco QQQ Trust',515.32,1.12],NVDA:['NVIDIA Corp.',138.27,2.34],AAPL:['Apple Inc.',232.48,-.38],TSLA:['Tesla Inc.',348.16,1.62],IWM:['iShares Russell 2000',224.73,-.22],MSFT:['Microsoft Corp.',428.31,.45],AMD:['Advanced Micro Devices',145.61,-1.06]};

const benchmarks=['SPY','QQQ','IWM'];
const quoteFields=['last','previousClose','changePct','open','high','low','bid','ask','volume','averageVolume','week52High','week52Low'];
const noLauncher='IB needs the local Trading launcher. Open http://127.0.0.1:3000 using Start Trading.bat on the PC running IB Gateway/TWS.';
const unreachable='The local IB connection did not answer. Click Retry or check the Trading window.';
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
 async function get(env,path,params={},method='GET'){
  if(!env?.IB?.fetch)throw Error(noLauncher);
  let response;
  try{response=await env.IB.fetch(`http://ib.internal/${path}?${new URLSearchParams(params)}`,{method});}
  catch{throw Error(unreachable);}
  const data=await response.json().catch(()=>{throw Error(unreachable);});
  if(!response.ok)throw Object.assign(Error(data.error||unreachable),{providerStatus:response.status});
  return data;
 }
 const status=env=>get(env,'status').catch(error=>({connected:false,status:'Unavailable',detail:error.message}));
 const shareCache=new Map();
 async function yahooShare(symbol){
  const hit=shareCache.get(symbol), checked=now();
  if(hit&&checked<hit.until)return hit.quote;
  let quote=null;
  try{
   const ticker=encodeURIComponent(symbol.replaceAll('.','-'));
   const response=await fetcher(`https://query2.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1d&range=1d`,{
    headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(2000),redirect:'error'
   });
   if(response.ok){
    const m=(await response.json())?.chart?.result?.[0]?.meta;
    if(m?.currency==='USD'&&['EQUITY','ETF'].includes(m.instrumentType)&&Number.isFinite(m.regularMarketPrice)&&m.regularMarketPrice>0&&
       Number.isFinite(m.regularMarketTime)&&m.regularMarketTime>0&&m.regularMarketTime*1000<=checked+60000){
     quote={symbol,name:String(m.shortName||symbol).slice(0,100),price:m.regularMarketPrice,
      change:Number.isFinite(m.regularMarketChangePercent)?m.regularMarketChangePercent:null,asOf:new Date(m.regularMarketTime*1000).toISOString(),
      source:'Yahoo Finance',quality:checked-m.regularMarketTime*1000>1800000?'Last session / stale':'Indicative'};
    }
   }
  }catch{/* A rate limit or outage must not delay or affect IB recovery. */}
  if(shareCache.size>=128)shareCache.delete(shareCache.keys().next().value);
  shareCache.set(symbol,{until:checked+(quote?60000:90000),quote});
  return quote;
 }
 const demoCache=new Map();
 async function chain(env,symbol,expiry,{demo=false,focus=false,start,anchor,width,scan=false,progressive=false}={}){
  if(demo){
   const key=`${symbol}/${expiry||''}`, prior=demoCache.get(key);
   if(prior&&now()-prior.time<60000)return {...prior.data,cache:'hit'};
   const data=simulated(symbol,expiry,now());
   if(demoCache.size>=64)demoCache.delete(demoCache.keys().next().value);
   demoCache.set(key,{time:now(),data});return {...data,cache:'miss',priced:data.rows.length};
  }
  const data=await get(env,'chain',{symbol,...(expiry?{expiry}:{}),...(start!=null?{start}:{}),...(anchor!=null?{anchor}:{}),...(width!=null?{width}:{}),focus:Number(focus),scan:Number(scan),progressive:Number(progressive)});
  return {...data,priced:data.rows.filter(o=>mid(o)!==null).length};
 }
 return {chain,status,
  retry:env=>get(env,'retry',{},'POST'),
  async scanChain(env,symbol,expiry,demo){
   let result=await chain(env,symbol,expiry,{demo,scan:true});
   const ready=result=>result.rows.filter(row=>row.delta!=null&&row.oi!=null&&row.bid>0&&row.ask>=row.bid).length>=4;
   for(let i=0;!demo&&i<6&&!ready(result);i++){
    await pause(400);result=await chain(env,symbol,result.expiry,{start:result.start,scan:true});
   }
   if(!demo&&!(result.spot>0))throw Error('IB has not provided an underlying price.');
   return result;
  },
  async market(env,demo=false,symbol='SPY'){
   const [ib,quotes]=await Promise.all([status(env),
    demo?{}:get(env,'quotes',{symbols:Object.keys(watch).join(','),cached:1}).catch(()=>({}))]);
   const fallbacks=!demo&&!ib.connected?Object.fromEntries((await Promise.all([...new Set([...Object.keys(watch).slice(0,6),symbol])].map(yahooShare))).filter(Boolean).map(q=>[q.symbol,q])):{};
   return {ib,share:fallbacks[symbol]??null,watch:Object.fromEntries(Object.entries(watch).map(([s,[name,demoPrice,demoChange]])=>{
    const q=quotes[s], fallback=fallbacks[s];
    return [s,demo?[name,demoPrice,demoChange,'Simulated']:fallback?[fallback.name,fallback.price,fallback.change,`Yahoo Finance · ${fallback.quality}`,fallback.asOf]:
     [q?.name||name,q?.spot??null,q?.changePct??null,q?.dataType]];
   }))};
  },
  async entryQuotes(env,symbol,effective,demo=false){
   if(demo){
    const reference=s=>Object.hasOwn(watch,s)?{symbol:s,status:'simulated',last:watch[s][1],changePct:watch[s][2]}:{symbol:s,status:'missing'};
    return {source:'Simulated reference',security:reference(symbol),benchmarks:benchmarks.map(reference),company:Object.hasOwn(watch,symbol)?{name:watch[symbol][0],source:'Demo reference'}:null};
   }
   const quotes=await get(env,'quotes',{symbols:[...new Set([symbol,...benchmarks])].join(',')});
   const q=quotes[symbol], at=Date.parse(effective);
   return {source:'IBKR',security:observedQuote(q,symbol,at),benchmarks:benchmarks.map(s=>observedQuote(quotes[s],s,at)),
    company:q?{name:q.name||null,type:'stock',exchange:q.exchange||null,source:'IBKR'}:null};
  },
  history:(env,symbol,start,end)=>get(env,'history',{symbol,start,end}),
  async stockQuote(env,symbol,demo=false){
   if(demo)return {symbol,last:Object.hasOwn(watch,symbol)?watch[symbol][1]:null,status:'simulated'};
   try{
    const q=(await get(env,'quotes',{symbols:symbol}))[symbol];
    if(q?.last>0)return observedQuote(q,symbol,now());
   }catch{/* An indicative price is still useful when the local IB feed is unavailable. */}
   const fallback=await yahooShare(symbol);
   return fallback?{symbol,last:fallback.price,status:fallback.quality,observedAt:fallback.asOf,source:fallback.source}:{symbol,status:'missing'};
  },
  fundamentals:(env,symbol,cached=false)=>get(env,'fundamentals',{symbol,...(cached?{cached:1}:{})}),
  fundamentalsSync:(env,method)=>get(env,'fundamentals-sync',{},method)
 };
}
