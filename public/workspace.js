import {money,pnl,presets} from './engine.js';
import {entries,quoteComparison,strategyGuide} from './research.js';

const symbols=text=>[...new Set(text.toUpperCase().split(/[\s,]+/).filter(Boolean))];
export function workspaceUI({state,$,esc,btn,field,panel,heading,dialog,submit,api,render,route,toast,profit,refreshWork,tradeDialog,switchWorkspace,openScanChain}){
 const portfolios=()=>state.collections.filter(c=>c.kind==='portfolio');
 const portfolioName=id=>portfolios().find(c=>c.id===id)?.name??'Unassigned';
 const portfolioOptions=(id='',all=false)=>`${all?`<option value="*" ${id==='*'?'selected':''}>All portfolios</option>`:''}<option value="">Unassigned</option>${portfolios().map(c=>`<option value="${esc(c.id)}" ${c.id===id?'selected':''}>${esc(c.name)}</option>`).join('')}`;
 const button=(text,action,id)=>btn(text,action,'outline',`data-id="${esc(id)}"`);
 const download=(filename,data)=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 function collectionDialog(kind,item){
  const d=dialog(item?`Edit ${kind}`:`New ${kind}`,'Changes apply only to this workspace.',`${field('name','Name',item?.name,'text','required maxlength="64"')}${kind==='watchlist'?`<label>Symbols (up to 24, separated by spaces or commas)<textarea name="symbols">${esc(item?.symbols.join(', ')??'')}</textarea></label>`:''}${submit('Save')}`,async b=>{
   await api(`work/collections${item?'/'+item.id:''}`,item?'PUT':'POST',{name:b.name,kind,symbols:symbols(b.symbols??'')});
   await refreshWork();d.close();render();toast('Collection saved.');
  });
 }
 function collections(){
  return `${heading('ORGANIZE','Collections','Group paper trades and keep reusable symbol lists.')}${['portfolio','watchlist'].map(kind=>`<section class="panel content-panel">${panel(kind==='portfolio'?'Portfolios':'Watchlists',kind==='portfolio'?'Assign a portfolio from a trade ticket or journal.':'Open symbols in Options Lab or send a list to the scanner.',btn(`New ${kind}`,`new-${kind}`,'primary'))}<div class="inset collection-grid">${state.collections.filter(c=>c.kind===kind).map(c=>{
   const trades=state.trades.filter(t=>t.portfolio===c.id), closed=trades.filter(t=>t.exit);
   return `<article class="collection-card"><h3>${esc(c.name)}</h3><p>${kind==='portfolio'?`${trades.length} trades · ${money(closed.reduce((sum,t)=>sum+profit(t),0))} realized`:`${c.symbols.length} symbols`}</p><div class="tool-row">${button('Edit name'+(kind==='watchlist'?' / symbols':''),'edit-collection',c.id)}${kind==='portfolio'?button('Open journal','portfolio-journal',c.id):button('Scan watchlist','scan-watchlist',c.id)}</div>${kind==='watchlist'?`<div class="tool-row">${c.symbols.map(s=>btn(esc(s),'symbol','quiet',`data-symbol="${esc(s)}"`)).join('')}</div>`:''}</article>`;
  }).join('')||'<p>Nothing saved yet.</p>'}</div></section>`).join('')}`;
 }
 function admin(){
  if(state.user.role!=='admin')return heading('ADMINISTRATION','Access required','Sign in as the administrator to access these controls.');
  const data=state.admin;
  return `${heading('ADMINISTRATION','Account controls',`Operator: ${esc(state.user.actor)} · Selected workspace: ${esc(state.user.username)}`)}${state.localhost?`<section class="panel content-panel">${panel('GitHub sync','Accounts and trades sync through the private repository connected by the administrator.',`<div class="tool-row">${btn('Retry GitHub sync','github-sync','outline')}${btn('Change GitHub token','github-connect','outline')}</div>`)}</section>`:''}<section class="panel content-panel">${panel('Registrations','This does not prevent existing users from signing in.',btn(data.registration?'Pause registrations':'Open registrations','registration','outline'))}<div class="scroll"><table class="records"><thead><tr><th>Account</th><th>Status</th><th>Controls</th></tr></thead><tbody>${data.accounts.map(a=>`<tr><td>${esc(a.username)}</td><td>${a.owner?'Owner':a.disabled?'Disabled':a.needs_password?'Needs new password':'Enabled'}</td><td><div class="tool-row">${!a.disabled&&a.username!==state.user.username?button('Open workspace','admin-open',a.username):''}${!a.owner?button(a.disabled?'Enable':'Disable',a.disabled?'admin-enable':'admin-disable',a.username):''}${button('Reset account password','admin-reset',a.username)}</div></td></tr>`).join('')}</tbody></table></div></section><section class="panel content-panel">${panel('Account audit','Most recent account actions.')}<div class="scroll"><table class="records"><thead><tr><th>Recorded UTC</th><th>Action</th><th>Actor</th><th>Workspace</th></tr></thead><tbody>${data.events.map(e=>`<tr><td>${esc(e.recorded)}</td><td>${esc(e.action)}</td><td>${esc(e.actor)}</td><td>${esc(e.workspace??'Installation')}</td></tr>`).join('')}</tbody></table></div></section>`;
 }
 function evidenceChart(bars){
  const low=Math.min(...bars.map(b=>b.low)),high=Math.max(...bars.map(b=>b.high));
  const y=price=>95-(price-low)*84/(high-low||1);
  return `<svg class="evidence-chart" viewBox="0 0 450 105" role="img" aria-label="Recent completed daily close prices"><polyline class="pay-line" points="${bars.map((b,i)=>`${8+i*434/(bars.length-1)},${y(b.close)}`).join(' ')}"/></svg>`;
 }
 function scanner(){
  const table=(state.scanResults??[]).map(r=>`<article class="collection-card"><h3>${esc(r.symbol)}</h3>${r.error?`<p>${esc(r.error)}</p>`:''}${r.price?`<h4>Price evidence</h4>${r.price.error?`<p>${esc(r.price.error)}</p>`:`<p>${esc(r.price.source)} · ${esc(r.price.asOf)} · ${r.price.bars.length} displayed bars</p>${evidenceChart(r.price.bars)}<div class="tool-row">${r.price.hits.map((h,i)=>btn(`${esc(h.name)} · ${esc(h.direction)} · ${money(h.level)}`,'scan-ticket','outline',`data-id="${esc(r.symbol)}:${i}"`)).join('')||'<p>No matching price rules.</p>'}</div>`}`:''}${r.options?`<h4>Options evidence</h4>${r.options.error?`<p>${esc(r.options.error)}</p>`:`<p>${esc(r.options.source)}${r.options.stale?' · Stale':''} · ${esc(r.options.expiry)} · ${r.options.near} liquid contracts within 10% of spot · observed ${esc(r.options.asOf)}</p>${r.options.candidates.map(o=>`<p><b>${esc(o.name)}</b> · strikes ${o.strikes.map(money).join(' / ')} · conservative credit ${money(o.credit*100)} per spread</p>`).join('')||'<p>No verified spread candidate from the available quotes and delta.</p>'}${btn('Open this chain','scan-chain','quiet',`data-id="${esc(r.symbol)}"`)}`}`:''}</article>`).join('');
  return `${heading('SETUP RESEARCH','Scanner','Screen a ticker list for PAM, technical and options patterns. Results are candidates for manual review.')}
  <section class="panel content-panel">${panel('Scan inputs','Daily-bar price rules use completed sessions. Options screen uses one expiration and does not infer delta.')}<form id="scan-form" class="inset"><div class="form-grid triple">${field('symbols','Symbols (up to 24)',state.scanInput?.symbols??'SPY, QQQ','text','required maxlength="280"')}<label>Screen<select name="kind">${[['both','Price & options'],['price','PAM & technical'],['options','Options']].map(([v,n])=>`<option value="${v}" ${state.scanInput?.kind===v?'selected':''}>${n}</option>`).join('')}</select></label>${field('expiry','Options expiration (optional)',state.scanInput?.expiry,'date')}</div><details><summary>Use your own completed daily bars (one symbol)</summary><label>OHLC JSON<textarea name="bars" placeholder='[{"date":"YYYY-MM-DD","open":100,"high":105,"low":95,"close":102}]'>${esc(state.scanInput?.bars??'')}</textarea></label></details><button class="btn primary" ${state.scanning?'disabled':''}>${state.scanning?'Scanning…':'Run scan'}</button></form></section><section class="panel content-panel">${panel('Evidence','Review trend, location, earnings, IV rank and margin separately. No trade is placed by the scanner.')}<div class="inset collection-grid">${table||'<p>Run a scan to see candidates and missing data.</p>'}</div></section>`;
 }
 let scanJob=0;
 async function runScan(b){
  if(state.scanning)return;
  const list=symbols(b.symbols);if(!list.length||list.length>24||list.some(s=>!/^[A-Z][A-Z0-9.-]{0,9}$/.test(s)))throw Error('Enter up to 24 valid symbols.');
  let bars;if(b.bars.trim()&&b.kind!=='options'){if(list.length!==1)throw Error('Uploaded bars are for one symbol at a time.');try{bars=JSON.parse(b.bars);}catch{throw Error('Daily bars must be valid JSON.');}}
  state.scanInput=b;state.scanning=true;state.scanResults=[];render();
  const job=++scanJob, results=new Array(list.length);let cursor=0;
  try{await Promise.all(Array.from({length:Math.min(3,list.length)},async()=>{
   for(let i=cursor++;i<list.length&&job===scanJob;i=cursor++){
    try{results[i]=await api('work/scan','POST',{symbol:list[i],kind:b.kind,expiry:b.expiry,mode:state.mode,bars});}
    catch(error){results[i]={symbol:list[i],error:error.message};}
   }
  }));if(job===scanJob)state.scanResults=results;}finally{if(job===scanJob){state.scanning=false;if(state.view==='scanner')render();}}
 }
 function guide(kind,name){
  const item=kind==='Strategy'?strategyGuide(name):null;
  const entry=Object.hasOwn(entries[kind]??{},name)?entries[kind][name]:null;
  const recorded=state.trades.filter(t=>kind==='Strategy'?t.strategy===name:t.entries.some(e=>e.kind===kind&&e.name===name));
  const closed=recorded.filter(t=>t.exit);
  const content=`<p>${esc(item?.text??entry?.[0]??'No built-in definition for this name. Review recorded examples, notes and outcomes below.')}</p>${item?.legs.length?`<ul>${item.legs.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`:''}${item?.url||entry?.[1]?`<p><a class="btn outline" href="${esc(item?.url??entry[1])}" target="_blank" rel="noopener noreferrer">Open source reference</a></p>`:''}<p>${recorded.length} recorded · ${closed.length} closed · ${money(closed.reduce((sum,t)=>sum+profit(t),0))} realized after fees</p><ul>${recorded.slice(0,6).map(t=>`<li>${esc(t.symbol)} · ${esc(t.effective.slice(0,10))} · ${t.exit?money(profit(t)):'Open'}${t.notes?` — ${esc(t.notes.slice(0,260))}`:''}</li>`).join('')}</ul>${btn('Done','dismiss')}`;
  dialog(esc(name),`${esc(kind)} refresher`,content,()=>{});
 }
 const guideButton=(kind,name)=>btn(esc(name),'guide','quiet',`data-kind="${esc(kind)}" data-name="${esc(name)}"`);
 function library(){
  const groups={Strategy:[...new Set(['Long Stock','Short Stock',...Object.keys(presets),...state.trades.map(t=>t.strategy)])]};
  for(const kind of ['PAM','Technical','Custom'])groups[kind]=[...new Set([...Object.keys(entries[kind]??{}),...state.trades.flatMap(t=>t.entries.filter(e=>e.kind===kind).map(e=>e.name))])];
  return `${heading('STRATEGY REFERENCE','Setup library','Refresh a trade structure or entry method, review your examples, and open its source.')}
   <section class="panel content-panel">${panel('Find a setup','Strategy structure is separate from the signal that got you into the trade.')}<div class="inset"><input id="guide-filter" type="search" aria-label="Filter setups" placeholder="Filter names…">${Object.entries(groups).map(([kind,names])=>`<section class="guide-group"><h3>${esc(kind)}</h3><div class="tool-row">${names.map(n=>guideButton(kind,n)).join('')||'<p>Named custom setups appear after you log them.</p>'}</div></section>`).join('')}</div></section>`;
 }
 function history(){
  return `${heading('COUNTERFACTUAL RESEARCH','Quote history','Browse captured option chains and compare alternative marks without changing the ledger.')}
  <section class="panel content-panel">${panel('Saved chains','A saved chain is one expiration, not a continuous feed. Simulated and provider data remain separate.')}<form id="snapshot-form" class="inset tool-row">${field('symbol','Filter by symbol',state.snapshotSymbol??'','text','maxlength="10"')}<button class="btn primary">Find snapshots</button></form><div id="snapshot-results" class="inset">${snapshotRows()}</div></section>`;
 }
 function snapshotRows(){
  if(!state.snapshots)return '<p>Search all symbols or enter a ticker.</p>';
  return `${state.snapshots.length?`<div class="scroll"><table class="records"><thead><tr><th>Symbol</th><th>Expiration</th><th>Source</th><th>Observed (UTC)</th><th>Contracts</th><th></th></tr></thead><tbody>${state.snapshots.map(s=>`<tr><td>${esc(s.symbol)}</td><td>${esc(s.expiry)}</td><td>${esc(s.source)}</td><td>${esc(s.as_of)}</td><td>${s.contracts}</td><td>${button('Review / export','snapshot-review',s.id)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No snapshots for this search. Open Options Lab and choose Capture snapshot to save one.</p>'}${state.moreSnapshots?btn('Load older snapshots','snapshot-more','outline'):''}`;
 }
 let historyJob=0;
 async function loadSnapshots(symbol='',more=false){
  const job=++historyJob, params=new URLSearchParams({symbol});
  const last=more&&state.snapshots?.at(-1);
  if(last){params.set('before',last.captured);params.set('cursor',last.id);}
  const r=await api(`work/snapshots?${params}`);
  if(job!==historyJob)return;
  state.snapshotSymbol=symbol;state.snapshots=last?[...state.snapshots,...r.snapshots]:r.snapshots;state.moreSnapshots=r.more;
  const box=$('#snapshot-results');if(box)box.innerHTML=snapshotRows();
 }
 async function reviewSnapshot(id){
  const {snapshot:s}=await api(`work/snapshots/${id}`);
  const trades=state.trades.filter(t=>t.symbol===s.symbol&&t.type==='Options'&&t.effective<=s.as_of&&t.legs.some(l=>l.expiry===s.expiry));
  const rows=trades.map(t=>`<tr><td>${esc(t.strategy)} · ${esc(t.effective.slice(0,10))}</td><td>${money(profit(t))}</td><td>${money(quoteComparison(t,s))}</td><td>${money(quoteComparison(t,s,{spread:false}))}</td></tr>`).join('');
  const d=dialog(`${esc(s.symbol)} · ${esc(s.expiry)}`,`${esc(s.source)} · ${esc(s.as_of)} · ${s.rows.length} saved contracts`,`<p>Comparisons hold the logged entry constant and change only the exit mark. They include entry fees, omit hypothetical exit fees, and do not establish fills. Missing, crossed or other-expiry quotes are not imputed.</p>${rows?`<div class="scroll"><table class="records"><thead><tr><th>Trade</th><th>Recorded net</th><th>Bid/ask exit</th><th>Mid exit</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p>No eligible logged option trade for this symbol and expiration.</p>'}<details><summary>Inspect saved contracts</summary><div class="scroll snapshot-quotes"><table class="records"><thead><tr><th>Strike</th><th>Right</th><th>Bid</th><th>Ask</th><th>IV</th><th>Delta</th><th>OI</th></tr></thead><tbody>${s.rows.map(o=>`<tr><td>${money(o.strike)}</td><td>${esc(o.right)}</td><td>${money(o.bid)}</td><td>${money(o.ask)}</td><td>${o.iv==null?'—':(o.iv*100).toFixed(1)+'%'}</td><td>${esc(o.delta??'—')}</td><td>${esc(o.oi??'—')}</td></tr>`).join('')}</tbody></table></div></details><div class="tool-row"><button type="button" id="snapshot-export" class="btn outline">Export full chain JSON</button>${btn('Done','dismiss')}</div>`,()=>{});
  $('#snapshot-export',d).onclick=()=>download(`verdant-${s.symbol}-${s.expiry}-${s.as_of.slice(0,10)}.json`,s);
 }
 function scenario(t){
  if(!t)return;
  const d=dialog('Trade what-if',`${esc(t.symbol)} · ${esc(t.strategy)} · Model only; no ledger changes.`,`<div class="form-grid triple">${field('price','Underlying price',t.spot??t.legs[0].premium,'number','required min="0"')}${field('days','Days after entry',0,'number','required min="0" max="3650"')}${field('iv','IV shift (percentage points)',0,'number','required min="-95" max="200"')}${field('fee','Hypothetical exit fees',t.exit?.fee??0,'number','required min="0"')}${field('units','Hypothetical quantity',t.qty,'number','required min="1" max="1000000"')}</div><p id="scenario-result" class="info" aria-live="polite"></p>${submit('Calculate')}`,b=>{
   if(!Number.isInteger(+b.units))throw Error('Quantity must be a whole number.');
   const net=pnl(t.legs,+b.price,+b.days,+b.iv/100,Date.parse(t.effective))*+b.units-t.fee-+b.fee;
   $('#scenario-result',d).textContent=`Modeled net: ${money(net)} · Recorded net: ${money(profit(t))}. Uses stored IV or 25% when missing; no assignment, slippage or dividends.`;
  });
 }
 async function adminAction(action,body){
  const result=await api(`work/admin/${action}`,'POST',body);
  if(result.token){historyJob++;scanJob++;return switchWorkspace(result.token);}
  state.admin=await api('work/admin');render();toast('Account controls updated.');
 }
 const actions={
  'new-portfolio':()=>collectionDialog('portfolio'),'new-watchlist':()=>collectionDialog('watchlist'),
  'edit-collection':e=>{const c=state.collections.find(c=>c.id===e.dataset.id);if(c)collectionDialog(c.kind,c);},
  'portfolio-journal':e=>{state.portfolioFilter=e.dataset.id;route('journal');},
  'scan-watchlist':e=>{const c=state.collections.find(c=>c.id===e.dataset.id);state.scanInput={symbols:c.symbols.join(', ')};route('scanner');},
  'scan-ticket':e=>{const [symbol,index]=e.dataset.id.split(':'),r=state.scanResults.find(r=>r.symbol===symbol);tradeDialog(false,{...r.price.hits[index],symbol,asOf:r.price.asOf,source:r.price.source,bars:r.price.bars});},
  'scan-chain':e=>{const scan=state.scanResults.find(r=>r.symbol===e.dataset.id);openScanChain(scan.symbol,scan.options.expiry);},
  guide:e=>guide(e.dataset.kind,e.dataset.name),
  'snapshot-review':e=>reviewSnapshot(e.dataset.id),'snapshot-more':()=>loadSnapshots(state.snapshotSymbol,true),
  'snapshot-capture':async()=>{
   const c=state.chain;if(!c||state.loading||c.stale)return;
   const r=await api('work/snapshots','POST',{symbol:c.symbol,expiry:c.expiry,mode:state.mode,start:c.start});
   toast(r.duplicate?'Already captured in this five-minute interval.':'Option quote window captured.');
  },
  'trade-scenario':e=>scenario(state.trades.find(t=>t.id===e.dataset.id)),
  'assign-portfolio':e=>{
   const t=state.trades.find(t=>t.id===e.dataset.id);if(!t)return;
   const d=dialog('Assign portfolio',`${esc(t.symbol)} · ${esc(t.strategy)}`,`<label>Portfolio<select name="portfolio">${portfolioOptions(t.portfolio)}</select></label>${submit('Save')}`,async b=>{
    await api(`work/trades/${t.id}/portfolio`,'PUT',b);await refreshWork();d.close();render();
   });
  },
  registration:()=>adminAction('registration',{enabled:!state.admin.registration}),
  'admin-open':e=>adminAction('open',{username:e.dataset.id}),
  'admin-enable':e=>adminAction('enable',{username:e.dataset.id}),
  'admin-disable':e=>{
   const username=e.dataset.id,d=dialog('Disable account',`Revoke sessions and block sign-in for ${esc(username)}. This does not delete trades.`,submit('Disable account'),async()=>{await adminAction('disable',{username});d.close();});
  },
  'admin-reset':e=>{
   const username=e.dataset.id,d=dialog('Reset password',`Set a new sign-in password for ${esc(username)} and revoke their sessions.`,`${field('password','New password','','password','required minlength="12" maxlength="128" autocomplete="new-password"')}${submit('Reset password')}`,async b=>{await adminAction('reset',{username,...b});d.close();});
  }
 };
 return {collections,admin,scanner,library,history,actions,runScan,loadSnapshots,portfolioOptions,portfolioName,guideButton};
}
