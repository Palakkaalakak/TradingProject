import {money,pnl,presets} from './engine.js';
import {entries,quoteComparison,strategyGuide} from './research.js';

import {profiles,manualCourse,parseSymbols,combineSymbols,MAX_SYMBOLS} from './setups.js';
import {scannerUI} from './scanner.js';
export function workspaceUI({state,$,esc,btn,field,panel,heading,dialog,submit,api,render,route,toast,profit,refreshWork,tradeDialog,switchWorkspace,openStock,openScanChain}){
 const portfolios=()=>state.collections.filter(c=>c.kind==='portfolio');
 const portfolioName=id=>portfolios().find(c=>c.id===id)?.name??'Unassigned';
 const portfolioOptions=(id='',all=false)=>`${all?`<option value="*" ${id==='*'?'selected':''}>All portfolios</option>`:''}<option value="">Unassigned</option>${portfolios().map(c=>`<option value="${esc(c.id)}" ${c.id===id?'selected':''}>${esc(c.name)}</option>`).join('')}`;
 const button=(text,action,id)=>btn(text,action,'outline',`data-id="${esc(id)}"`);
 const download=(filename,data)=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 function collectionDialog(kind,item,draft={}){
  const watch=kind==='watchlist', values=item??draft, selected=values.profiles??[];
  const lists=state.collections.filter(c=>c.kind==='watchlist'&&c.id!==item?.id);
  const d=dialog(item?`Edit ${kind}`:watch?'Watchlist builder':'New portfolio',watch?'Tag one or more strategies, then enter tickers or combine existing lists. Tags prefill the scanner.':'Changes apply only to this workspace.',`${field('name','Name',values.name,'text','required maxlength="64"')}${watch?`
   <details class="scan-details" ${selected.length?'open':''}><summary>Strategy profiles</summary><div class="scan-profile-picker">${profiles.map(p=>`<label class="check"><input type="checkbox" name="profile" value="${p.id}" ${selected.includes(p.id)?'checked':''}> ${esc(p.name)}</label>`).join('')}</div></details>
   ${lists.length?`<details class="scan-details"><summary>Combine saved lists</summary><p class="scan-muted">Combine by union or intersection, then include any tickers entered below. The source lists stay unchanged.</p><label>Combine using<select name="combine" aria-label="Combine using"><option value="any">Union · include any list</option><option value="all">Intersection · require every list</option></select></label><div class="scan-profile-picker">${lists.map(c=>`<label class="check"><input name="source" type="checkbox" value="${esc(c.id)}"> ${esc(c.name)} (${c.symbols.length})</label>`).join('')}</div><label class="check"><input type="checkbox" name="inherit" checked> Also include the source lists’ strategy tags</label></details>`:''}
   <label>Tickers (space, comma or semicolon separated)<textarea name="symbols" rows="4" maxlength="${MAX_SYMBOLS*11}">${esc(values.symbols?.join(', ')??'')}</textarea></label><p class="scan-muted" id="watchlist-preview" role="status"></p><ul class="scan-muted" id="watchlist-checklist"></ul>`:''}${submit(watch?'Save watchlist':'Save')}`,async (b,f)=>{
   const contents=watch?preview(f):{symbols:[],profiles:[]};
   await api(`work/collections${item?'/'+item.id:''}`,item?'PUT':'POST',{name:b.name,kind,...contents});
   await refreshWork();d.close();render();toast(watch?'Watchlist saved.':'Portfolio saved.');
  });
  function preview(f){
   const form=new FormData(f), sources=form.getAll('source').map(id=>lists.find(c=>c.id===id)).filter(Boolean);
   return {symbols:combineSymbols([parseSymbols(form.get('symbols')),combineSymbols(sources.map(c=>c.symbols),form.get('combine'))]),profiles:combineSymbols([form.getAll('profile'),form.has('inherit')?sources.flatMap(c=>c.profiles):[]])};
  }
  if(watch){const f=$('form',d);const update=()=>{const previewed=preview(f);$('#watchlist-preview',d).textContent=`${previewed.symbols.length} unique tickers / ${MAX_SYMBOLS} max · ${previewed.profiles.length} strategy tags`;$('#watchlist-checklist',d).innerHTML=profiles.filter(p=>previewed.profiles.includes(p.id)).map(p=>`<li><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}</a>: ${esc(p.review)}</li>`).join('');};f.addEventListener('input',update);f.addEventListener('change',update);update();}
 }
 const research=scannerUI({state,$,esc,btn,field,panel,heading,api,render,route,toast,tradeDialog,openScanChain,openStock,createWatchlist:d=>collectionDialog('watchlist',null,d),download});
 function collections(){
  return `${heading('ORGANIZE','Collections','Group paper trades and keep reusable symbol lists.')}${['portfolio','watchlist'].map(kind=>`<section class="panel content-panel">${panel(kind==='portfolio'?'Portfolios':'Watchlists',kind==='portfolio'?'Assign a portfolio from a trade ticket or journal.':'Build single-strategy or combined lists, then scan them again as conditions change.',btn(kind==='portfolio'?'New portfolio':'Build watchlist',`new-${kind}`,'primary'))}<div class="inset collection-grid">${state.collections.filter(c=>c.kind===kind).map(c=>{
   const trades=state.trades.filter(t=>t.portfolio===c.id), closed=trades.filter(t=>t.exit);
   return `<article class="collection-card"><h3>${esc(c.name)}</h3><p>${kind==='portfolio'?`${trades.length} trades · ${money(closed.reduce((sum,t)=>sum+profit(t),0))} realized`:`${c.symbols.length} symbols`}</p><div class="tool-row">${button('Edit name'+(kind==='watchlist'?' / symbols':''),'edit-collection',c.id)}${kind==='portfolio'?button('Open journal','portfolio-journal',c.id):button('Scan watchlist','scan-watchlist',c.id)+button('Duplicate','duplicate-watchlist',c.id)+button('Delete','delete-watchlist',c.id)}</div>${kind==='watchlist'?`<div class="scan-tags">${profiles.filter(p=>c.profiles.includes(p.id)).map(p=>`<span>${esc(p.name)}</span>`).join('')}</div><details class="scan-details"><summary>View tickers</summary><div class="tool-row">${c.symbols.map(s=>btn(esc(s),'symbol','quiet',`data-symbol="${esc(s)}"`)).join('')||'<p>No tickers yet.</p>'}</div></details>`:''}</article>`;
  }).join('')||'<p>Nothing saved yet.</p>'}</div></section>`).join('')}`;
 }
 function admin(){
  if(state.user.role!=='admin')return heading('ADMINISTRATION','Access required','Sign in as the administrator to access these controls.');
  const data=state.admin;
  return `${heading('ADMINISTRATION','Account controls',`Operator: ${esc(state.user.actor)} · Selected workspace: ${esc(state.user.username)}`)}${state.localhost?`<section class="panel content-panel">${panel('GitHub sync','Accounts and trades sync through the private repository connected by the administrator.',`<div class="tool-row">${btn('Retry GitHub sync','github-sync','outline')}${btn('Change GitHub token','github-connect','outline')}</div>`)}</section>`:''}<section class="panel content-panel">${panel('Registrations','This does not prevent existing users from signing in.',btn(data.registration?'Pause registrations':'Open registrations','registration','outline'))}<div class="scroll"><table class="records"><thead><tr><th>Account</th><th>Status</th><th>Controls</th></tr></thead><tbody>${data.accounts.map(a=>`<tr><td>${esc(a.username)}</td><td>${a.owner?'Owner':a.disabled?'Disabled':a.needs_password?'Needs new password':'Enabled'}</td><td><div class="tool-row">${!a.disabled&&a.username!==state.user.username?button('Open workspace','admin-open',a.username):''}${!a.owner?button(a.disabled?'Enable':'Disable',a.disabled?'admin-enable':'admin-disable',a.username):''}${button('Reset account password','admin-reset',a.username)}</div></td></tr>`).join('')}</tbody></table></div></section><section class="panel content-panel">${panel('Account audit','Most recent account actions.')}<div class="scroll"><table class="records"><thead><tr><th>Recorded UTC</th><th>Action</th><th>Actor</th><th>Workspace</th></tr></thead><tbody>${data.events.map(e=>`<tr><td>${esc(e.recorded)}</td><td>${esc(e.action)}</td><td>${esc(e.actor)}</td><td>${esc(e.workspace??'Installation')}</td></tr>`).join('')}</tbody></table></div></section>`;
 }
 function guide(kind,name){
  const item=kind==='Strategy'?strategyGuide(name):null;
  const entry=Object.hasOwn(entries[kind]??{},name)?entries[kind][name]:null;
  const profile=profiles.find(p=>p.name===name);
  const recorded=state.trades.filter(t=>kind==='Strategy'?t.strategy===name:t.entries.some(e=>e.kind===kind&&e.name===name));
  const closed=recorded.filter(t=>t.exit);
  const content=`<p>${esc(item?.text??entry?.[0]??profile?.review??'No built-in definition for this name. Review recorded examples, notes and outcomes below.')}</p>${item?.legs.length?`<ul>${item.legs.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`:''}${item?.url||entry?.[1]||profile?.url?`<p><a class="btn outline" href="${esc(item?.url??entry?.[1]??profile?.url)}" target="_blank" rel="noopener noreferrer">Open source reference</a></p>`:''}<p>${recorded.length} recorded · ${closed.length} closed · ${money(closed.reduce((sum,t)=>sum+profit(t),0))} realized after fees</p><ul>${recorded.slice(0,6).map(t=>`<li>${esc(t.symbol)} · ${esc(t.effective.slice(0,10))} · ${t.exit?money(profit(t)):'Open'}${t.notes?` — ${esc(t.notes.slice(0,260))}`:''}</li>`).join('')}</ul>${btn('Done','dismiss')}`;
  dialog(esc(name),`${esc(kind)} refresher`,content,()=>{});
 }
 const guideButton=(kind,name)=>btn(esc(name),'guide','quiet',`data-kind="${esc(kind)}" data-name="${esc(name)}"`);
 function library(){
  const groups={Strategy:[...new Set(['Long Stock','Short Stock',...Object.keys(presets),...state.trades.map(t=>t.strategy)])]};
  for(const kind of ['PAM','Technical','Custom'])groups[kind]=[...new Set([...Object.keys(entries[kind]??{}),...state.trades.flatMap(t=>t.entries.filter(e=>e.kind===kind).map(e=>e.name))])];
  return `${heading('STRATEGY REFERENCE','Strategies','Pick a strategy, open its course guide, and build a watchlist or scan for candidates.','<a class="btn outline" href="#scanner">Open scanner</a>')}
   <section class="panel content-panel">${panel('Course playbooks','Screenable profiles surface candidates. Manual playbooks require chart, valuation, volatility or event context.')}<div class="inset"><div class="scan-grid"><label>Search strategies<input id="guide-filter" type="search" placeholder="Search names or families…"></label><label>Family<select id="guide-family" aria-label="Family"><option value="">All families</option><option>PAM</option><option>Stock</option><option>Options</option></select></label></div><p id="guide-empty" hidden>No strategies match these filters.</p><div class="guide-cards collection-grid">${[...profiles,...manualCourse].map(p=>`<article class="collection-card" data-guide-name="${esc(p.name)}" data-family="${p.family}"><div class="scan-tags"><span>${p.family}</span><span>${p.id?'Scanner profile':'Manual review'}</span></div><h3>${esc(p.name)}</h3>${p.rule?`<p><b>Scanner:</b> ${esc(p.rule)}</p>`:''}<p><b>Review:</b> ${esc(p.review)}</p><div class="tool-row"><a class="btn quiet" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Course guide</a>${p.id?button('Configure scan','scan-profile',p.id):''}${button('Build watchlist','profile-watchlist',p.name)}</div></article>`).join('')}</div></div></section>
   <section class="panel content-panel">${panel('Trade structures & journal setups','See recipe legs, entry definitions and recorded examples.')}<div class="inset">${Object.entries(groups).map(([kind,names])=>`<section class="guide-group"><h3>${esc(kind)}</h3><div class="tool-row">${names.map(n=>guideButton(kind,n)).join('')||'<p>Named custom setups appear after you log them.</p>'}</div></section>`).join('')}</div></section>`;
 }
 function filterGuides(){
  const value=$('#guide-filter').value.trim().toLowerCase(), family=$('#guide-family').value;let shown=0;
  for(const card of document.querySelectorAll('[data-guide-name]')){card.hidden=Boolean(family&&card.dataset.family!==family)||!`${card.dataset.guideName} ${card.dataset.family}`.toLowerCase().includes(value);if(!card.hidden)shown++;}
  $('#guide-empty').hidden=shown>0;
  for(const button of document.querySelectorAll('.guide-group [data-name]'))button.hidden=Boolean(value&&!button.dataset.name.toLowerCase().includes(value));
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
  if(result.token){historyJob++;return switchWorkspace(result.token);}
  state.admin=await api('work/admin');render();toast('Account controls updated.');
 }
 const actions={
  'new-portfolio':()=>collectionDialog('portfolio'),'new-watchlist':()=>collectionDialog('watchlist'),
  'edit-collection':e=>{const c=state.collections.find(c=>c.id===e.dataset.id);if(c)collectionDialog(c.kind,c);},
  'portfolio-journal':e=>{state.portfolioFilter=e.dataset.id;route('journal');},
  ...research.actions,
  'profile-watchlist':e=>{const name=e.dataset.id,p=profiles.find(p=>p.name===name);collectionDialog('watchlist',null,{name,profiles:p?[p.id]:[]});},
  'duplicate-watchlist':e=>{const c=state.collections.find(c=>c.id===e.dataset.id);if(c)collectionDialog('watchlist',null,{...c,name:`${c.name.slice(0,57)} (copy)`});},
  'delete-watchlist':e=>{const c=state.collections.find(c=>c.id===e.dataset.id);if(!c)return;const d=dialog('Delete watchlist',`${esc(c.name)} will be removed. Paper trades and other lists are unaffected.`,submit('Delete watchlist'),async()=>{await api(`work/collections/${c.id}`,'DELETE');await refreshWork();d.close();if(state.scanInput?.universe===c.id)state.scanInput=undefined;render();toast('Watchlist deleted.');});},
  guide:e=>guide(e.dataset.kind,e.dataset.name),
  'snapshot-review':e=>reviewSnapshot(e.dataset.id),'snapshot-more':()=>loadSnapshots(state.snapshotSymbol,true),
  'snapshot-capture':async()=>{
   const c=state.chain;if(!c||state.loading||c.stale||c.partial)return;
   const r=await api('work/snapshots','POST',{symbol:c.symbol,expiry:c.expiry,mode:state.mode,start:c.start,width:state.chainRange===4?9:21});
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
 return {collections,admin,scanner:research.scanner,library,history,actions,runScan:research.runScan,scanChange:research.change,filterGuides,loadSnapshots,portfolioOptions,portfolioName,guideButton};
}
