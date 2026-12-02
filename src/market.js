import {DAY,dte,expirationTime,model,mid} from '../public/engine.js';
export const watch = {SPY:['SPDR S&P 500 ETF',592.74,.84],QQQ:['Invesco QQQ Trust',515.32,1.12],NVDA:['NVIDIA Corp.',138.27,2.34],AAPL:['Apple Inc.',232.48,-.38],TSLA:['Tesla Inc.',348.16,1.62],IWM:['iShares Russell 2000',224.73,-.22],MSFT:['Microsoft Corp.',428.31,.45],AMD:['Advanced Micro Devices',145.61,-1.06]};
const arr=v=>Array.isArray(v)?v:v?[v]:[];
const numeric=(v)=> (typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(+v)?+v:null;
function expiries(now){const day=new Date(now);return Array.from({length:12},(_,i)=>new Date(now+DAY*((5-day.getUTCDay()+7)%7+7*(i+1))).toISOString().slice(0,10));}
export function simulated(symbol,expiry,now=Date.now()){
 const meta=watch[symbol]; if(!meta)throw Error('No demo chain for this symbol. Configure Tradier for additional symbols.');
 const [,spot,change]=meta, dates=expiries(now); expiry||=dates[3]; if(!dates.includes(expiry))throw Error('Expiration unavailable.');
 const step=spot>200?5:2.5, center=Math.round(spot/step)*step;
 const rows=Array.from({length:41},(_,i)=>center+(i-20)*step).filter(k=>k>0).flatMap(strike=>['C','P'].map(right=>{
  const iv=.16+Math.abs(strike-spot)/spot*.22+(right==='P'?.012:0), price=model(right,spot,strike,dte(expiry,now),iv), spread=.06+price*.016;
  return {id:`${symbol}-${expiry}-${strike}-${right}`,expiry,strike,right,bid:+Math.max(.01,price-spread/2).toFixed(2),ask:+Math.max(.02,price+spread/2).toFixed(2),last:+Math.max(.01,price).toFixed(2),iv,multiplier:100,oi:Math.round(8500/(1+Math.abs(strike-center)/step)),source:'Simulated'};
 }));
 return {symbol,spot,change,dates,expiry,rows,source:'Simulated',asOf:new Date(now).toISOString()};
}
export function tradierChain(raw,expiry){return arr(raw.options?.option).map(o=>({id:o.symbol,expiry,strike:numeric(o.strike),right:{call:'C',put:'P'}[o.option_type],bid:numeric(o.bid),ask:numeric(o.ask),last:numeric(o.last),iv:numeric(o.greeks?.mid_iv),delta:numeric(o.greeks?.delta),theta:numeric(o.greeks?.theta),gamma:numeric(o.greeks?.gamma),vega:numeric(o.greeks?.vega),rho:numeric(o.greeks?.rho),bidSize:numeric(o.bidsize),askSize:numeric(o.asksize),bidTime:numeric(o.bid_date),askTime:numeric(o.ask_date),greeksTime:typeof o.greeks?.updated_at==='string'?o.greeks.updated_at:null,volume:numeric(o.volume),oi:numeric(o.open_interest),multiplier:numeric(o.contract_size),quoteTime:numeric(o.trade_date),source:'Tradier sandbox'})).filter(o=>o.id&&o.strike>0&&o.right&&o.multiplier===100);}
export function marketClient({fetcher=fetch,now=Date.now}={}){
 const cache=new Map(), pending=new Map(); let active=0;
 const remember=(key,task,ttl)=>{const prior=cache.get(key); if(prior&&now()-prior.time<ttl)return Promise.resolve({...prior.value,cache:'hit'});
  if(pending.has(key))return pending.get(key);
  const work=Promise.resolve().then(task).then(value=>{if(cache.size>=250)cache.delete(cache.keys().next().value);cache.set(key,{value,time:now()});return {...value,cache:'miss'};}).catch(error=>{if(prior&&now()-prior.time<300000)return {...prior.value,stale:true,cache:'stale',warning:error.message};throw error;}).finally(()=>pending.delete(key));pending.set(key,work);return work;};
 async function get(token,path,params){if(active>=16)throw Error('Provider busy; try again shortly.'); active++;try{
  const r=await fetcher(`https://sandbox.tradier.com/v1/markets/${path}?${new URLSearchParams(params)}`,{headers:{Authorization:`Bearer ${token}`,Accept:'application/json'},signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!r.ok)throw Error(`Tradier returned HTTP ${r.status}.`);return await r.json();
 }finally{active--;}}
 async function metadata(token,symbol){return remember('meta:'+symbol,async()=>{const [exp,quote]=await Promise.all([get(token,'options/expirations',{symbol,includeAllRoots:false}),get(token,'quotes',{symbols:symbol})]);const dates=arr(exp.expirations?.date).filter(d=>expirationTime(d)>now()).sort();const q=arr(quote.quotes?.quote)[0];const spot=numeric(q?.last);if(!(spot>0)||!dates.length)throw Error('No priced underlying or listed expirations from Tradier.');return {symbol,dates,spot,change:numeric(q.change_percentage),spotTime:numeric(q.trade_date),source:'Tradier sandbox (delayed)'};},60000);}
 return {async chain(token,symbol,expiry){
  if(!token)return remember('demo:'+symbol+':'+(expiry||'default'),()=>simulated(symbol,expiry,now()),60000);
  const meta=await metadata(token,symbol);expiry||=meta.dates.find(x=>dte(x,now())>=25)||meta.dates[0];if(!meta.dates.includes(expiry))throw Error('Expiration unavailable.');
  const data=await remember('chain:'+symbol+':'+expiry,async()=>{const rows=tradierChain(await get(token,'options/chains',{symbol,expiration:expiry,greeks:true}),expiry);if(!rows.length)throw Error('No standard contracts returned for this expiration.');return {rows,asOf:new Date(now()).toISOString()};},60000);
  return {...meta,...data,expiry,stale:Boolean(meta.stale||data.stale),priced:data.rows.filter(o=>mid(o)!==null).length};
 },async history(token,symbol,start,end){if(!token)throw Error('Configure a Tradier sandbox token, or upload daily bars.');return arr((await get(token,'history',{symbol,start,end,interval:'daily'})).history?.day);}};
}
