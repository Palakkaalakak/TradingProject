import {money} from './engine.js';
import {profiles,priceProfiles,parseSymbols,isSymbol,MAX_SYMBOLS,MAX_OPTION_SYMBOLS,selectScanResults,rankScanResults} from './setups.js';

const defaults={universe:'manual',symbols:'SPY, QQQ',kind:'price',filter:'focused',profiles:[],join:'any',direction:'any',lookback:1,sector:'',minPrice:'',minVolume:'',minDollar:'',minRvol:'',minRelative:'',maxHighDistance:'',regime:'',minGrowth:'',benchmark:'',fundamentals:'',marketOnly:'',expiry:'',bars:''};
const presets={
 preparation:{profiles:['base-ready','pullback','impulse-ema','impulse-macd'],minVolume:150000},
 pam:{profiles:['inside-ready','flush','channel','swing'],minVolume:100000,lookback:3},
 momentum:{profiles:['base','consolidation','explosive'],direction:'Bullish',minPrice:10,minVolume:200000,minRelative:0,benchmark:'1',maxHighDistance:15},
 reversal:{profiles:['sweep','force','engulfing','pin','smr','capitulation'],minVolume:200000,lookback:3,benchmark:'1'},
 rotation:{profiles:['mvr'],direction:'Bullish',minVolume:200000,minRelative:0,benchmark:'1',fundamentals:'1',minGrowth:0},
};
const PAGE=20;
const waits=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let snapshot;
async function universe(){
 if(!snapshot)snapshot=fetch('/sp500.json').then(r=>{if(!r.ok)throw Error('S&P 500 snapshot unavailable.');return r.json();}).catch(error=>{snapshot=null;throw error;});
 return snapshot;
}
export function scannerUI({state,$,esc,btn,field,panel,heading,api,render,route,toast,tradeDialog,openScanChain,openStock,createWatchlist,download}){
 const select=(name,label,values,selected)=>`<label>${label}<select name="${name}" aria-label="${esc(label)}">${values.map(([v,n])=>`<option value="${esc(v)}" ${String(selected)===String(v)?'selected':''}>${esc(n)}</option>`).join('')}</select></label>`;
 const metadata=()=>new Map((state.scanUniverse?.constituents??[]).map(row=>[row[0],row]));
 const collection=key=>state.collections.find(c=>c.id===key&&c.kind==='watchlist');
 const listChoices=()=>state.collections.filter(c=>c.kind==='watchlist').map(c=>[c.id,`${c.name} (${c.symbols.length})`]);
 const listPrefill=list=>{const ids=list.profiles.filter(id=>id!=='options');return {universe:list.id,profiles:ids,kind:list.profiles.includes('options')&&list.symbols.length<=MAX_OPTION_SYMBOLS?(ids.length?'both':'options'):'price'};};
 const settings=()=>({...defaults,...state.scanInput});
 const selectedRows=()=>rankScanResults(selectScanResults(state.scanResults??[],{...state.scanSession?.settings,show:state.scanView},metadata()),state.scanSort);
 function controls(b){
  const sp=b.universe==='sp500', list=collection(b.universe), kind=sp?'price':b.kind;
  const sectors=[...new Set((state.scanUniverse?.constituents??[]).map(row=>row[2]))].sort();
  return `<fieldset ${state.scanning?'disabled':''}><div class="scan-grid inset">
   ${select('universe','Universe',[['manual','Manual ticker list'],['sp500','S&P 500 constituents'],...listChoices()],b.universe)}
   ${select('kind','Data to screen',sp?[['price','Daily price & volume']]:[['price','Daily price & volume'],['both','Price and option chains'],['options','Option chains only']],kind)}
   ${kind!=='options'?select('preset','Course preset',[['','Custom / choose preset'],['momentum','Market Snapper · momentum'],['preparation','Trend template & impulse pullbacks'],['pam','PAM · watch levels & confirmed pivots'],['reversal','PAM & stock · reversals'],['rotation','MVR · momentum + revenue shortlist']], ''):''}
   ${kind!=='options'?select('filter','Detection mode',[['focused','Focused · custom rules'],['broad','Broad · standard indicators & prefilters']],b.filter):''}
   ${b.universe==='manual'?field('symbols','Tickers',b.symbols,'text',`required maxlength="${MAX_SYMBOLS*11}" placeholder="AAPL, MSFT, SPY"`):''}
   ${kind!=='price'?field('expiry','Chain expiration (optional)',b.expiry,'date'):''}
   ${sp?select('sector','S&P 500 sector',[['','All sectors'],...sectors.map(s=>[s,s])],b.sector):''}
   </div><div class="inset scan-source">${sp?(state.scanUniverse?`${state.scanUniverse.constituents.length} listed shares · <a href="${esc(state.scanUniverse.source)}" target="_blank" rel="noopener noreferrer">constituent snapshot</a> retrieved ${esc(state.scanUniverse.retrieved)}. Not live index membership.`:'Loading constituent snapshot…'):list?`${list.symbols.length} symbols from ${esc(list.name)}. <a href="#collections">Manage watchlists</a>`:`Separate tickers with a space, comma or semicolon. <a href="#collections">Build a watchlist</a>`}</div>
   ${kind!=='options'?`<details class="inset scan-details" ${b.profiles.length||state.scanFiltersOpen?'open':''}><summary>Strategy & indicator filters ${b.profiles.length?`· ${b.profiles.length} selected`:''}</summary><p class="scan-muted">Leave all unchecked to screen every price profile. Broad mode includes pre-setups, not just triggers. Neither mode can guarantee complete coverage. When screening both feeds, Match all also requires option liquidity.</p><div class="scan-profile-picker">${priceProfiles.map(p=>`<label class="check"><input type="checkbox" value="${p.id}" name="profile" ${b.profiles.includes(p.id)?'checked':''}> ${esc(p.name)}</label>`).join('')}</div><div class="scan-grid">${select('join','Combine selected profiles',[['any','Match any'],['all','Match all']],b.join)}${select('direction','Direction',[['any','Either direction'],['Bullish','Bullish'],['Bearish','Bearish']],b.direction)}${select('lookback','Lookback (completed sessions)',[1,3,5,10].map(n=>[n,`${n} session${n===1?'':'s'}`]),b.lookback)}${field('minPrice','Minimum close ($)',b.minPrice,'number','min="0" step="0.01"')}${field('minVolume','Minimum 20-day average volume',b.minVolume,'number','min="0" step="1"')}</div></details>`:''}
   ${kind!=='options'?`<details class="inset scan-details" ${state.scanContextOpen||b.benchmark||b.fundamentals?'open':''}><summary>Market context, liquidity &amp; fundamentals</summary>
   <p class="scan-muted">SPY comparison uses aligned completed daily closes, not IBD rank. Growth is latest reported fiscal-year revenue versus the preceding year, from the VMI cache. Enabled thresholds exclude missing values.</p>
   <div class="scan-grid">${field('minDollar','Min. dollar-volume proxy (USD)',b.minDollar,'number','min="0"')}${field('minRvol','Min. relative volume (×)',b.minRvol,'number','min="0"')}${field('maxHighDistance','Max. % below 252-day high',b.maxHighDistance,'number','min="0" max="100"')}
   ${field('minRelative','Min. 20-session return vs. SPY (%)',b.minRelative)}${select('regime','SPY regime',[['','Any'],['bull','Rising · close > SMA50 > SMA200'],['bear','Falling · close < SMA50 < SMA200'],['mixed','Mixed']],b.regime)}
   ${field('minGrowth','Min. fiscal-year revenue growth (%)',b.minGrowth)}
   ${select('benchmark','Fetch SPY context',[['','Only when a filter needs it'],['1','Always']],b.benchmark)}${select('fundamentals','Read synced VMI data',[['','Only when a filter needs it'],['1','Always']],b.fundamentals)}
   ${select('marketOnly','Historical data coverage',[['','Allow stale leads (labeled)'],['1','Exclude stale IB history']],b.marketOnly)}</div></details>`:''}
   ${kind!=='options'&&b.universe==='manual'?`<details class="inset scan-details" ${b.bars||state.scanBarsOpen?'open':''}><summary>Supply your own daily bars (one ticker)</summary><p class="scan-muted">Paste up to 500 dated OHLC rows. Add <code>volume</code> for volume-based rules. The current New York date is excluded.</p><label>OHLC JSON<textarea name="bars" rows="4" placeholder='[{"date":"YYYY-MM-DD","open":100,"high":105,"low":95,"close":102,"volume":250000}]'>${esc(b.bars)}</textarea></label></details>`:''}</fieldset>`;
 }
 function scanner(){
  const b=settings();
  if(b.universe==='sp500'&&!state.scanUniverse&&!state.loadingUniverse&&!state.universeError)loadUniverse();
  return `${heading('SETUP RESEARCH','Scanner','Find candidates, inspect the evidence, and turn a shortlist into a reusable watchlist.', '<a class="btn outline" href="#library">Browse strategies</a>')}
   <section class="panel content-panel">${panel('Scan configuration','Uses IB daily bars and options when connected. Uploaded OHLC also works for price rules; simulated chains do not qualify as setups.')}
   <form id="scan-form"><div id="scan-controls">${controls(b)}</div><div class="inset tool-row"><button class="btn primary" ${state.scanning?'disabled':''}>${state.scanning?'Scanning…':'Run scan'}</button>${state.scanning?btn('Stop scan','scan-stop','outline'):''}${state.scanSession?btn('Jump to results','scan-jump','quiet'):''}<span class="scan-muted">${esc(state.universeError??'Large price scans are paced; keep this tab open. Chain scans are capped at 24 tickers.')}</span></div></form></section>
   <section class="panel content-panel" aria-label="Scan results" id="scan-results-section" tabindex="-1">${panel('Results','Signals are research leads, not trade recommendations. Review the linked guide and any missing context.')}
   <div id="scan-progress" class="inset" role="status" aria-live="polite">${progress()}</div><div id="scan-results" class="inset">${resultView()}</div></section>`;
 }
 async function loadUniverse(){
  const user=state.user;state.loadingUniverse=true;
  try{const data=await universe();if(user===state.user)state.scanUniverse=data;return data;}
  catch(error){if(user===state.user)state.universeError=error.message;return null;}
  finally{if(user===state.user){state.loadingUniverse=false;if(state.view==='scanner')updateControls();}}
 }
 function read(form){
  const f=new FormData(form), before=settings();
  const s={...before,...Object.fromEntries(f),profiles:f.has('filter')?f.getAll('profile'):before.profiles,lookback:+(f.get('lookback')??before.lookback)};
  if(before.universe!==s.universe){s.sector='';const watch=collection(s.universe);if(watch)Object.assign(s,listPrefill(watch));else if(s.universe==='sp500')s.kind='price';}
  return s;
 }
 function updateControls(focus){
  const box=$('#scan-controls');if(!box)return;
  const b=settings();box.innerHTML=controls(b);
  if(focus)box.querySelector(`[name="${focus}"]`)?.focus();
 }
 function change(target){
  if(target.matches('#scan-results [name="sort"]')){state.scanSort=target.value;state.scanPage=0;refreshResults();$('#scan-results [name="sort"]')?.focus();return;}
  const form=target.closest('#scan-form');if(!form||!target.name||state.scanning)return;
  state.scanFiltersOpen=Boolean(form.querySelectorAll('details')[0]?.open&&form.querySelector('[name="profile"]'));
  state.scanBarsOpen=Boolean(form.querySelector('[name="bars"]')?.closest('details').open);
  state.scanInput=read(form);
  state.scanContextOpen=Boolean(form.querySelector('[name="minDollar"]')?.closest('details').open);
  if(target.name==='preset'&&Object.hasOwn(presets,target.value)){
   const {universe,symbols,sector,bars}=state.scanInput;
   state.scanInput={...defaults,universe,symbols,sector,bars,...presets[target.value]};updateControls('preset');return;
  }
  if(target.name==='universe'||target.name==='kind'){
   updateControls(target.name);
   if(state.scanInput.universe==='sp500'&&!state.scanUniverse&&!state.loadingUniverse){state.universeError=null;loadUniverse();}
  }
 }
 function progress(){
  const s=state.scanSession;if(!s)return '<p class="scan-muted">Run a scan to see coverage, matches, and data gaps here.</p>';
  const errors=s.results.filter(r=>r.error||r.price?.error||r.options?.error).length;
  const gaps=selectScanResults(s.results,{show:'issues'}).length;
  const info=s.running?s.waiting?'Provider rate limit · cooling down':s.pause?'Stopping after in-flight requests':'Scanning':s.results.length<s.list.length?'Stopped · partial coverage':'Finished';
  return `<div class="scan-progress"><b>${info}</b><span>${s.results.length} / ${s.list.length} checked · ${errors} with errors · ${gaps} with warnings</span><progress value="${s.results.length}" max="${s.list.length}" aria-label="Scan progress"></progress></div>`;
 }
 const chart=bars=>{
  const low=Math.min(...bars.map(b=>b.low)),high=Math.max(...bars.map(b=>b.high));
  return `<svg class="evidence-chart" viewBox="0 0 450 105" role="img" aria-label="Recent completed daily close prices"><polyline class="pay-line" points="${bars.map((b,i)=>`${8+i*434/(bars.length-1)},${95-(b.close-low)*84/(high-low||1)}`).join(' ')}"/></svg>`;
 };
 function resultCard(r, meta){
  const p=r.price,o=r.options, bars=p?.bars, i=p?.indicators;
  const {direction='any',benchmark,fundamentals}=state.scanSession.settings, ctx=p?.context,f=r.fundamentals;
  const pct=value=>Number.isFinite(value)?`${value.toFixed(1)}%`:'—';
  const hits=(p?.signals??[]).map((h,index)=>({h,index})).filter(({h})=>direction==='any'||direction===h.direction);
  const canOpen=Boolean(o&&!o.error);
  return `<article class="collection-card scan-card"><div class="scan-card-title"><div><h3>${esc(r.symbol)}</h3>${meta?`<p>${esc(meta[1])} · ${esc(meta[2])}</p>`:''}</div><div class="tool-row">${btn('Stock desk','scan-stock','outline',`data-id="${esc(r.symbol)}"`)}${btn('Options Lab','scan-open','quiet',`data-id="${esc(r.symbol)}"`)}</div></div>
   ${r.error?`<p class="scan-warning">${esc(r.error)}</p>`:''}
   ${p?.error?`<p class="scan-warning">Price: ${esc(p.error)}</p>`:p?`<p class="scan-muted">${esc(p.source)} · ${esc(p.asOf)}${p.stale?' · stale history':''}</p><div class="scan-tags"><span>Close ${money(i.close)}</span><span>Avg vol ${i.adv20==null?'—':Math.round(i.adv20).toLocaleString()}</span><span>ATR14 ${money(i.atr14)}</span></div>
   <p class="scan-muted">20-session return ${pct(ctx?.ret20)} · vs. SPY ${pct(ctx?.relative20)} · SPY regime ${esc(ctx?.regime??'—')} · below 252-day high ${pct(ctx?.highDistance252)}</p>
   ${benchmark&&ctx?.relative20==null?'<p class="scan-warning">Aligned benchmark history unavailable.</p>':''}
   ${hits.map(({h,index})=>`<div class="scan-hit"><b>${esc(h.name)} · ${esc(h.direction)}${h.phase?' · '+esc(h.phase):''}</b><span>${esc(h.reason)} · ${money(h.level)} · ${esc(h.date)}</span><div class="tool-row">${p.stale||h.phase?'':btn('Paper ticket','scan-ticket','quiet',`data-id="${esc(r.symbol)}:${index}"`)}<a class="btn quiet" href="${esc(priceProfiles.find(p=>p.id===h.profile)?.url??'#library')}" target="_blank" rel="noopener noreferrer">Course rule</a></div></div>`).join('')||'<p>No matching price rules for this direction.</p>'}
   ${p.unavailable.length?`<p class="scan-warning">Insufficient history or volume: ${esc(p.unavailable.map(id=>priceProfiles.find(x=>x.id===id)?.name).join(', '))}</p>`:''}
   <details class="scan-details"><summary>Price chart and indicators</summary>${chart(bars)}<p class="scan-muted">SMA50 ${money(i.sma50)} · SMA200 ${money(i.sma200)} · volume vs. prior 20-day average ${i.rvol==null?'—':i.rvol.toFixed(2)+'×'}</p></details>`:''}
   ${fundamentals?`<p class="${f?.stale||f?.revenueGrowth==null?'scan-warning':'scan-muted'}">VMI revenue growth ${pct(f?.revenueGrowth)}${f?.fiscalEnd?' · FY '+esc(f.fiscalEnd):''}${f?.stale?' · stale cache':''}${f?.error?' · '+esc(f.error):''}</p>`:''}
   ${o?.error?`<p class="scan-warning">Options: ${esc(o.error)}</p>`:canOpen?`<p class="scan-muted">${esc(o.source)}${o.stale?' · Stale':''} · ${esc(o.expiry)} · ${o.near} liquid contracts near spot · observed ${esc(o.asOf)}</p>${o.coverage?.warning?`<p class="scan-warning">${esc(o.coverage.warning)}</p>`:''}${o.candidates.map(c=>`<p><b>${esc(c.name)}</b> · strikes ${c.strikes.map(money).join(' / ')} · conservative credit ${money(c.credit*100)} per spread</p>`).join('')||'<p>No spread candidate from the available quotes and delta.</p>'}`:''}</article>`;
 }
 function resultView(){
  const s=state.scanSession;if(!s)return '<p class="scan-muted">After running, you can inspect the charts, retry failed symbols, export evidence, or save the matching tickers.</p>';
  const rows=selectedRows(), meta=metadata(), page=Math.min(state.scanPage??0,Math.max(0,Math.ceil(rows.length/PAGE)-1));
  const show=state.scanView??'matches';
  return `<div class="scan-result-tools"><div class="tool-row" aria-label="Result views">${[['matches','Matches'],['all','All checked'],['issues','Data issues']].map(([id,label])=>btn(label,'scan-view',show===id?'primary':'outline',`data-id="${id}" aria-pressed="${id===show}"`)).join('')}</div><div class="tool-row">
   ${!s.running&&s.results.length<s.list.length?btn('Resume remaining','scan-resume','outline'):''}${!s.running&&s.results.some(r=>r.error||r.price?.error||r.options?.error)?btn('Retry errors','scan-retry','outline'):''}
   ${rows.length?btn('Export current view','scan-export','quiet'):''}${selectScanResults(s.results,s.settings,meta).some(r=>!r.price?.stale&&!r.options?.stale)?btn('Save matches as watchlist','scan-save','outline'):''}</div></div>
   ${select('sort','Rank results',[['universe','Universe order'],['recent','Most recent setup'],['relative','20-session relative strength'],['volume','Relative volume'],['revenue','Fresh revenue growth']],state.scanSort??'universe')}
   <p class="scan-muted">${rows.length} shown by this view · ${s.settings.filter==='focused'?'Focused':'Broad'} · ${s.settings.lookback} completed session(s)${s.settings.profiles.length?' · '+esc(s.settings.profiles.map(id=>priceProfiles.find(p=>p.id===id)?.name).join(', ')):''}</p>
   ${rows.length?`<div class="collection-grid">${rows.slice(page*PAGE,(page+1)*PAGE).map(r=>resultCard(r,meta.get(r.symbol))).join('')}</div>`:'<p>No results in this view yet. Use All checked to review non-matches, or Data issues to inspect coverage gaps.</p>'}
   ${rows.length>PAGE?`<nav class="tool-row scan-pagination" aria-label="Result pages">${btn('Previous','scan-page','outline',`data-id="${page-1}" ${page===0?'disabled':''}`)}<span>Page ${page+1} of ${Math.ceil(rows.length/PAGE)}</span>${btn('Next','scan-page','outline',`data-id="${page+1}" ${(page+1)*PAGE>=rows.length?'disabled':''}`)}</nav>`:''}`;
 }
 function refreshResults(){const box=$('#scan-results');if(box)box.innerHTML=resultView();}
 function live(){const box=$('#scan-progress');if(box)box.innerHTML=progress();}
 async function runScan(){
  if(state.scanning||state.preparingScan)return;
  const b=read($('#scan-form'));state.scanInput=b;
  const user=state.user;state.preparingScan=true;
  try{
   const s={...b,kind:b.universe==='sp500'?'price':b.kind,minPrice:b.kind==='options'?0:+b.minPrice,minVolume:b.kind==='options'?0:+b.minVolume,sector:b.universe==='sp500'?b.sector:''};
   s.benchmark=s.kind!=='options'&&Boolean(b.benchmark||b.minRelative!==''||b.regime);
   s.fundamentals=s.kind!=='options'&&Boolean(b.fundamentals||b.minGrowth!=='');
   if(s.kind==='options')for(const key of ['minDollar','minRvol','minRelative','maxHighDistance','regime','minGrowth','marketOnly'])s[key]='';
   let data,list;
   if(b.universe==='sp500'){
    data=state.scanUniverse??await loadUniverse();if(!data)throw Error('Could not load the constituent snapshot. Try again.');
    if(user!==state.user)return;
    list=data.constituents.filter(row=>!s.sector||row[2]===s.sector).map(row=>row[0]);
   }else list=b.universe==='manual'?parseSymbols(b.symbols):collection(b.universe)?.symbols??[];
   const limit=s.kind==='price'?MAX_SYMBOLS:MAX_OPTION_SYMBOLS;
   if(!list.length||list.length>limit||list.some(x=>!isSymbol(x)))throw Error(`Choose 1–${limit} valid tickers. Use the price screen for larger watchlists.`);
   let bars;
   if(b.universe==='manual'&&b.bars.trim()&&s.kind!=='options'){
    if(list.length!==1)throw Error('Supplied bars are for one ticker at a time.');
    try{bars=JSON.parse(b.bars);}catch{throw Error('Daily bars must be valid JSON.');}
    if(s.benchmark)throw Error('SPY comparisons require IB history for both series. Clear benchmark filters or remove uploaded bars.');
    if(!Array.isArray(bars)||bars.length<2||bars.length>500)throw Error('Provide an array of 2–500 daily bars.');
   }
   if(s.kind!=='options'&&!state.ib.connected&&!bars)throw Error('Connect IB for price scans, or paste daily bars for one ticker.');
   if(s.kind==='options'&&state.mode!=='demo'&&!state.ib.connected)throw Error('Connect IB to scan options.');
   state.scanSession={settings:s,bars,list,results:[],mode:state.mode};state.scanPage=0;state.scanView='matches';
   await execute(list);
  }finally{if(user===state.user)state.preparingScan=false;}
 }
 async function execute(queue){
  const s=state.scanSession;if(!s||s.running||!queue.length)return;
  const running=()=>state.scanSession===s&&s.running&&!s.pause;
  const selected=s.settings.profiles.length?s.settings.profiles:priceProfiles.map(p=>p.id);
  s.running=true;s.pause=false;state.scanning=true;render();
  let cursor=0,next=0,cooldown=0;
  const throttle=s.bars||s.list.length<=3?0:s.settings.kind==='price'?750:1900;
  const rows=new Map(s.results.map(r=>[r.symbol,r]));
  async function scan(symbol){
   try{return await api('work/scan','POST',{symbol,kind:s.settings.kind,expiry:s.settings.expiry,mode:s.mode,bars:s.bars,profiles:selected,filter:s.settings.filter,lookback:s.settings.lookback,benchmark:s.settings.benchmark,fundamentals:s.settings.fundamentals});}
   catch(error){if(error.status===401||error.status===428)s.pause=true;return {symbol,error:error.message};}
  }
  async function waitForStart(){
   while(running()){
    const delay=Math.max(next,cooldown)-Date.now();
    if(delay<=0){next=Date.now()+throttle;return true;}
    await waits(Math.min(delay,500));
   }
   return false;
  }
  try{await Promise.all(Array.from({length:Math.min(3,queue.length)},async()=>{
   for(let i=cursor++;i<queue.length&&await waitForStart();i=cursor++){
    const symbol=queue[i];let r=await scan(symbol);
    const throttled=x=>x.price?.throttled||x.options?.throttled;
    if(running()&&throttled(r)){
     cooldown=Math.max(cooldown,Date.now()+60_000);s.waiting=true;live();
     if(await waitForStart())r=await scan(symbol);
     if(throttled(r)&&running()){s.pause=true;toast('Provider rate limit persisted. Resume after the limit resets.');}
    }
    if(state.scanSession!==s)return;
    s.waiting=Date.now()<cooldown;rows.set(symbol,r);
    s.results=s.list.filter(x=>rows.has(x)).map(x=>rows.get(x));
    state.scanResults=s.results;
    if(s.results.length<=4||s.results.length%10===0)refreshResults();
    if(s.results.length<=4||s.results.length%5===0)live();
   }
  }));}finally{
   if(state.scanSession===s){s.running=false;s.waiting=false;state.scanning=false;if(state.view==='scanner'){render();$('#scan-progress')?.setAttribute('tabindex','-1');$('#scan-progress')?.focus({preventScroll:true});}}
  }
 }
 function openScan(profile,list){
  if(state.scanning){route('scanner');toast('Stop the active scan before changing its configuration.');return;}
  if(list)state.scanInput={...defaults,...listPrefill(list)};
  else if(profile){const b=settings(), isOptions=profile==='options';state.scanInput={...b,universe:isOptions&&b.universe==='sp500'?'manual':b.universe,kind:isOptions?'options':'price',profiles:isOptions?[]:[profile]};}
  if(state.view==='scanner')render();else route('scanner');
 }
 const actions={
  'scan-watchlist':e=>openScan(null,collection(e.dataset.id)),
  'scan-profile':e=>openScan(e.dataset.id),
  'scan-jump':()=>$('#scan-results-section')?.focus(),
  'scan-stop':()=>{state.scanSession.pause=true;state.scanSession.waiting=false;live();},
  'scan-resume':()=>{const s=state.scanSession,done=new Set(s.results.map(r=>r.symbol));return execute(s.list.filter(x=>!done.has(x)));},
  'scan-retry':()=>execute(state.scanSession.results.filter(r=>r.error||r.price?.error||r.options?.error).map(r=>r.symbol)),
  'scan-view':e=>{state.scanView=e.dataset.id;state.scanPage=0;refreshResults();$(`#scan-results [data-id="${e.dataset.id}"]`)?.focus();},
  'scan-page':e=>{state.scanPage=+e.dataset.id;refreshResults();$('#scan-results').scrollIntoView({block:'start'});$('#scan-results [data-action="scan-view"][aria-pressed="true"]')?.focus({preventScroll:true});},
  'scan-ticket':e=>{const [symbol,index]=e.dataset.id.split(':'),p=state.scanResults?.find(r=>r.symbol===symbol)?.price,h=p?.signals[+index];if(h&&!h.phase&&!p.stale)tradeDialog(false,{...h,symbol,asOf:h.date,source:p.source,bars:p.bars.filter(b=>b.date<=h.date)});},
  'scan-stock':e=>openStock(e.dataset.id),
  'scan-daily':()=>{if(!state.scanning)state.scanInput={...defaults,universe:'sp500',...presets.momentum};route('scanner');},
  'scan-open':e=>{const r=state.scanResults?.find(r=>r.symbol===e.dataset.id);if(r)openScanChain(r.symbol,r.options?.expiry);},
  'scan-export':()=>{const {bars,...criteria}=state.scanSession.settings;download('verdant-scan.json',{criteria,view:state.scanView,requested:state.scanSession.list.length,checked:state.scanSession.results.length,snapshot:criteria.universe==='sp500'?{retrieved:state.scanUniverse?.retrieved,source:state.scanUniverse?.source}:null,results:selectedRows()});},
  'scan-save':()=>{const s=state.scanSession;const matches=selectScanResults(s.results,s.settings,metadata()).filter(r=>!r.price?.stale&&!r.options?.stale);if(!matches.length)throw Error('There are no non-stale matches to save.');createWatchlist({name:`Scan shortlist ${new Date().toISOString().slice(0,10)}`,symbols:matches.map(r=>r.symbol),profiles:[...(s.settings.kind==='options'?[]:s.settings.profiles),...(s.settings.kind!=='price'?['options']:[])]});}
 };
 return {scanner,runScan,change,actions};
}
