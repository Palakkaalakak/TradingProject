import {DAY,dte,presets} from './engine.js';

const root='https://github.com/Palakkaalakak/TradingProject/blob/main/references/course/';
const course=(file,anchor='')=>`${root}${file}_MASTER_DOCUMENT.md${anchor?'#'+anchor:''}`;
const pam=course('PAM','part-iv--force-strike-setups--screening-for-swing-trades');
const technical=course('STOCK_TRADING','technical-analysis-foundations--trends-supportresistance-moving-averages-indicators-candlestick-patterns--relative-strength');
export const entries={
 PAM:{'False Bottom':['A move below a prior swing low closes back above it. Check the original liquidity level, broader structure and confirmation; a sweep alone is not a reversal.',course('PAM','the-false-top-and-the-false-bottom-anatomy-of-a-manipulated-move')],
 'False Top':['A move above a prior swing high closes back below it. Check the original liquidity level, structure and confirmation.',course('PAM','the-false-top-and-the-false-bottom-anatomy-of-a-manipulated-move')],
 'Force Strike':['Start with a mother bar and an inside baby bar. Look for a false break of the mother range, then an execution bar back inside; complete within six bars. Review trend and location separately.',pam],
 'Inside Bar Break':['An inside range breaks in the direction of a larger move. Review the course context and distinguish a clean continuation from a false break.',course('PAM','inside-bar-break-ibb-a-non-manipulation-fractal-continuation-strategy')]},
 Technical:{Breakout:['A close through a defined range boundary; check range quality, follow-through and invalidation.',technical],Pullback:['A countertrend retracement within a larger trend; check whether structure holds and momentum resumes.',technical],
 'Trend reversal':['A transition away from the prior trend; check for a structure change and confirmation, not just one opposite bar.',technical],
 'Support bounce':['Price tests a support area and turns up; define the level and what would invalidate it.',technical],
 'Resistance rejection':['Price tests resistance and turns down; define the level and what would invalidate it.',technical],
 'Moving average crossover':['A faster average crosses a slower reference. Confirm the timeframe and check for range-bound whipsaws.',technical],
 'Momentum continuation':['A directional move resumes after a pause; verify trend alignment and how far price has already extended.',technical],
 'Opening range breakout':['Price breaks the opening range from a predefined intraday window. Daily bars cannot confirm it.',technical],
 'Mean reversion':['Price moves back toward a chosen reference after an extension. Define the reference and reject strong trend conditions.',technical]}
};
export function strategyGuide(name){
 if(name==='Long Stock'||name==='Short Stock')return {text:name==='Long Stock'?'Buy shares; the position gains as the share price rises.':'Short shares; the position gains as price falls. Upside price moves can create unbounded loss; borrow costs are not modeled.',url:technical,legs:[]};
 const recipe=Object.hasOwn(presets,name)?presets[name]:[];
 const notes={
  'Iron Condor':['Sell an inner put and call and buy farther wings. Review the credit, both wings and both break-evens.',course('OPTIONS','part-xi--the-iron-condor')],
  'Jade Lizard':['Sell a put and a call spread. Credit must cover the call-spread width to remove upside expiration loss; downside stock-like risk remains.',course('OPTIONS','part-v--the-jade-lizard')],
  'Cash-Secured Put':['Sell a put with cash reserved for assignment. A large underlying decline can produce a substantial loss.'],
  'Covered Call':['Hold shares and sell a call. Upside is capped; the premium only offsets part of the stock downside.'],
  'Protective Put':['Hold shares and buy a put for a downside floor through expiry. The premium reduces the return.'],
  Collar:['Hold shares, buy a protective put and sell a call. The put provides a floor and the call caps upside.'],
  'Custom Legs':['Build and review each leg manually. There is no fixed payoff or predefined risk bound.']
 };
 let [text,url]=Object.hasOwn(notes,name)?notes[name]:[];
 text??=name.match(/Calendar|Diagonal/)?'Sell a nearer expiration and buy a later one. The front-expiry payoff is modeled; monitor assignment, volatility and later-expiry exposure.':name.match(/Ratio|Backspread|Short|Synthetic/)?'Check both payoff tails before sizing. Unequal or uncovered legs can leave substantial or unbounded exposure.':name.match(/Straddle|Strangle/)?'The long put and call participate in a large move in either direction. Compare the total debit and both break-evens.':'Review the signed legs and expiration payoff. Check entry debit or credit, strike spacing, liquidity and risk before sizing.';
 return {text,url:url??course('OPTIONS'),legs:recipe.map(code=>{
  const [right,offset,quantity,expiry]=code.split(':');
  return `${+quantity<0?'Sell':'Buy'} ${Math.abs(+quantity)} ${right==='S'?'stock lot':`${right==='C'?'call':'put'} · ${+offset===0?'at anchor':`${Math.abs(+offset)} step${Math.abs(+offset)===1?'':'s'} ${+offset<0?'below':'above'} anchor`} · ${expiry?'later':'front'} expiry`}`;
 })};
}
export function normalizedBars(rows,before){
 const unique=new Map(), duplicates=new Set();
 for(const row of rows){
  if(!row?.date||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||row.date>=before)continue;
  const date=new Date(row.date+'T00:00:00Z');
  if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==row.date||[0,6].includes(date.getUTCDay()))continue;
  if(unique.has(row.date))duplicates.add(row.date);
  const prices=['open','high','low','close'].map(k=>typeof row[k]==='number'||typeof row[k]==='string'&&row[k].trim()?+row[k]:NaN);
  const [open,high,low,close]=prices;
  if(!prices.every(v=>Number.isFinite(v)&&v>0)||low>Math.min(open,close)||high<Math.max(open,close))continue;
  const volume=(typeof row.volume==='number'||typeof row.volume==='string'&&row.volume.trim())?+row.volume:NaN;
  unique.set(row.date,{date:row.date,open,high,low,close,...(Number.isFinite(volume)&&volume>=0?{volume}:{})});
 }
 return [...unique.values()].filter(b=>!duplicates.has(b.date)).sort((a,b)=>a.date.localeCompare(b.date));
}
export function priceScan(bars){
 if(bars.length<2)return [];
 const last=bars.at(-1), recent=bars.slice(-21,-1), prev=recent.at(-1), hits=[];
 const high=Math.max(...recent.map(b=>b.high)),low=Math.min(...recent.map(b=>b.low));
 const add=(kind,name,direction,level)=>hits.push({kind,name,direction,level,date:last.date});
 if(recent.length>=10){
  if(last.low<low&&last.close>low)add('PAM','False Bottom','Bullish',low);
  if(last.high>high&&last.close<high)add('PAM','False Top','Bearish',high);
  if(last.close>high)add('Technical','Breakout','Bullish',high);
  if(last.close<low)add('Technical','Breakout','Bearish',low);
 }
 const inside=(mother,baby)=>baby.high<mother.high&&baby.low>mother.low;
 const mother=bars.at(-3);
 if(mother&&inside(mother,prev)){
  if(last.close>mother.high)add('PAM','Inside Bar Break','Bullish',mother.high);
  if(last.close<mother.low)add('PAM','Inside Bar Break','Bearish',mother.low);
 }
 const window=bars.slice(-6);
 for(let i=0;i<window.length-3;i++){
  const m=window[i];if(!inside(m,window[i+1])||last.close<=m.low||last.close>=m.high)continue;
  const intermediate=window.slice(i+2,-1);
  if(last.close>last.open&&intermediate.some(b=>b.low<m.low)&&prev.close<=m.low)add('PAM','Force Strike','Bullish',m.low);
  if(last.close<last.open&&intermediate.some(b=>b.high>m.high)&&prev.close>=m.high)add('PAM','Force Strike','Bearish',m.high);
 }
 if(bars.length>=50){
  const avg=n=>bars.slice(-n).reduce((sum,b)=>sum+b.close,0)/n, fast=avg(20),slow=avg(50);
  if(fast>slow&&last.low<=fast&&last.close>fast&&last.close>prev.close)add('Technical','Pullback','Bullish',fast);
  if(fast<slow&&last.high>=fast&&last.close<fast&&last.close<prev.close)add('Technical','Pullback','Bearish',fast);
 }
 return hits.filter((hit,i)=>hits.findIndex(h=>h.name===hit.name&&h.direction===hit.direction)===i);
}
export function optionScan(chain,at=Date.now()){
 const quoted=chain.rows.filter(o=>o.bid>0&&o.ask>=o.bid);
 const oi=quoted.filter(o=>Number.isFinite(o.oi)), greeks=quoted.filter(o=>Number.isFinite(o.delta));
 const coverage={sampled:chain.rows.length,quoted:quoted.length,openInterest:oi.length,delta:greeks.length,warning:chain.source==='Simulated'?null:
  !quoted.length?'No two-sided quotes received for the sampled strikes.':!oi.length?'IB did not return open interest for the quoted sample.':
  !greeks.length?'IB did not return delta; spread candidates could not be evaluated.':null};
 const liquid=quoted.filter(o=>o.oi>=100&&(o.ask-o.bid)/((o.ask+o.bid)/2)<=.20);
 const near=liquid.filter(o=>Math.abs(o.strike-chain.spot)<=chain.spot*.10).length;
 const days=dte(chain.expiry,at), candidates=[];
 if(chain.stale||chain.source==='Simulated'||days<21||days>65)return {near,candidates,days,coverage};
 const short=(right,target)=>liquid.filter(o=>o.right===right&&Number.isFinite(o.delta)&&Math.sign(o.delta)===(right==='C'?1:-1)&&Math.abs(o.delta)>=.10&&Math.abs(o.delta)<=.35&&(right==='C'?o.strike>chain.spot:o.strike<chain.spot)).sort((a,b)=>Math.abs(Math.abs(a.delta)-target)-Math.abs(Math.abs(b.delta)-target))[0];
 const put=short('P',.20),call=short('C',.20);
 const wing=(leg)=>leg&&liquid.filter(o=>o.right===leg.right&&o.strike!==leg.strike&&(leg.right==='C'?o.strike>leg.strike:o.strike<leg.strike)).sort((a,b)=>Math.abs(a.strike-leg.strike)-Math.abs(b.strike-leg.strike))[0];
 const lo=wing(put),hi=wing(call);
 if(put&&call&&lo&&hi){const credit=put.bid+call.bid-lo.ask-hi.ask;if(credit>0)candidates.push({name:'Iron Condor',credit,strikes:[lo.strike,put.strike,call.strike,hi.strike]});}
 if(put&&call&&hi){const credit=put.bid+call.bid-hi.ask;if(credit>=hi.strike-call.strike)candidates.push({name:'Jade Lizard',credit,strikes:[put.strike,call.strike,hi.strike]});}
 return {near,candidates,days,coverage};
}
export function quoteComparison(trade,snapshot,{spread=true}={}){
 if(trade.symbol!==snapshot.symbol||trade.type!=='Options')return null;
 const quotes=new Map(snapshot.rows.map(o=>[`${o.expiry}/${o.strike}/${o.right}/${o.multiplier}`,o]));
 let close=0;
 for(const l of trade.legs){
  if(l.right==='S'){close+=l.qty*l.multiplier*snapshot.spot;continue;}
  const o=quotes.get(`${l.expiry}/${l.strike}/${l.right}/${l.multiplier}`);
  if(!(o?.bid>0&&o.ask>=o.bid))return null;
  close+=l.qty*l.multiplier*(spread?(l.qty>0?o.bid:o.ask):(o.bid+o.ask)/2);
 }
 const opening=trade.legs.reduce((sum,l)=>sum+l.qty*l.multiplier*l.premium,0);
 return (close-opening)*trade.qty-trade.fee;
}
export const scanStart=day=>new Date(Date.parse(day+'T00:00:00Z')-570*DAY).toISOString().slice(0,10);
