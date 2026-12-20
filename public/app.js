import {workspaceUI} from './workspace.js';
import {isSymbol,sourceLink} from './setups.js';
import {entries as libraryEntries} from './research.js';
import {accents,presets,profile,pnl,createSpread,money,mid,dte,sizeTrade,stockSizing,tradeExpectancy,DAY,entryDimensions,entryGroups} from './engine.js';
const $=(s,r=document)=>r.querySelector(s);
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const paths={logo:'<path d="M4 5h4l4 8 4-8h4l-8 15z" fill="currentColor" stroke="none"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',layers:'<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',book:'<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18m3-13h5m-5 4h5"/>',chart:'<path d="M4 3v17h17M8 15l4-5 4 2 5-6"/>',bolt:'<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="m10 2 4 0 1 3 2 1 3-1 2 4-2 2v2l2 2-2 4-3-1-2 1-1 3h-4l-1-3-2-1-3 1-2-4 2-2v-2L2 9l2-4 3 1 2-1z"/>',plus:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',trend:'<path d="m3 17 6-6 4 3 7-8m-5 0h5v5"/>',target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',wallet:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M17 10h4v5h-4a2.5 2.5 0 0 1 0-5z"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',chevron:'<path d="m9 6 6 6-6 6"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',shield:'<path d="M12 22s8-3 8-10V5l-8-3-8 3v7c0 7 8 10 8 10z"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'};
const icon=(name,n=18)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.chart}</svg>`;
const nav=[['overview','grid','Overview'],['guided','target','Guided Session'],['stocks','trend','Stock Desk'],['options','layers','Options Lab'],['journal','book','Trade Journal'],['analytics','chart','Analytics'],['plans','bolt','Automation'],['collections','layers','Collections'],['scanner','search','Scanner'],['library','book','Strategies'],['history','clock','Quote History'],['settings','settings','Settings']];
const defaults={equity:50000,risk:1,allocation:20,width:5,fee:0,target:null,accent:'green'};
const initialState=()=>({view:'overview',user:null,watch:{},trades:[],plans:[],chain:null,legs:[],strategy:'Iron Condor',symbol:'SPY',settings:{...defaults},scenario:{iv:0,days:0,range:8,show:true},chainRange:4,chainPage:null,selectedExpiry:null,ib:{status:'Checking',connected:false},mode:'auto',filter:'',group:'strategy'});
const state=initialState();
let workspaceReady=false, sessionToken=null;
// The localhost launcher hands setup authorization to this document, never to browser storage.
let localSetupKey=location.hostname==='127.0.0.1'?/^#local-setup=([a-f0-9]{64})$/.exec(location.hash)?.[1]:undefined;
if(localSetupKey)history.replaceState(history.state,'',location.pathname+location.search);
let chainJob=0, buildJob=0, toastTimer, activeChainKey=null, nextChainPoll=0, chainFailures=0, chainRequest;
function chainData(symbol,expiry,{start,anchor,background=false,signal}={}){
 const params=new URLSearchParams({symbol,mode:state.mode,width:background||state.chainRange!==4?21:9,...(expiry?{expiry}:{}),...(start!=null?{start}:{}),...(anchor!=null?{anchor}:{}),...(background?{background:'1'}:{})});
 return api(`chain?${params}`,'GET',undefined,AbortSignal.any([AbortSignal.timeout(6500),...(signal?[signal]:[])]));
}
const change=n=>n==null?'—':`${n>=0?'+':''}${n.toFixed(2)}%`;
const tone=n=>n>=0?'positive':'negative';
const date=v=>v?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(v.length===10?v+'T12:00:00Z':v)):'—';
const opts=(values,current)=>values.map(v=>`<option ${v===current?'selected':''}>${esc(v)}</option>`).join('');
const field=(name,label,value='',type='number',attrs='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${type==='number'?'step="any"':''} ${attrs}></label>`;
const btn=(text,action,cls='',extra='')=>`<button type="button" class="btn ${cls}" data-action="${action}" ${extra}>${text}</button>`;
const empty=(title,copy,action='')=>`<div class="empty"><span class="icon-tile">${icon('book')}</span><strong>${title}</strong><p>${copy}</p>${action}</div>`;
const signedValue=t=>t.legs.reduce((sum,l)=>sum+l.qty*l.multiplier*l.premium,0);
const profit=t=>t.exit?(t.exit.value-signedValue(t))*t.qty-t.fee-t.exit.fee:null;
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),4800);}
async function api(path,method='GET',data,signal=AbortSignal.timeout(45000)){
 const token=sessionToken;
 const res=await fetch('/api/'+path,{method,cache:'no-store',credentials:'omit',signal,headers:{...(token?{authorization:`Bearer ${token}`}:{}),...(data?{'content-type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
 const obj=await res.json();
 if(res.headers.get('X-Verdant-Sync')==='pending')toast('Saved on this PC. GitHub sync is pending.');
 if(token!==sessionToken)throw Error('Workspace changed.');
 if(!res.ok){if(res.status===428&&workspaceReady&&/^(?:work\/|market(?:$|\?|\/retry)|(?:chain|quote|fundamentals)\?|fundamentals\/sync$)/.test(path))githubRequired(obj.error);if(res.status===401&&workspaceReady&&/^(?:work\/|market(?:$|\?|\/retry)|(?:chain|quote|fundamentals)\?|fundamentals\/sync$)/.test(path)){workspaceReady=false;sessionToken=null;$('#dialog').close();gate('loading');location.reload();}throw Object.assign(Error(obj.error||'Request failed.'),{status:res.status});}
 return obj;
}
function route(v){location.hash=v;}
function view(){const v=location.hash.slice(1);return [...nav.map(n=>n[0]),'audit','admin'].includes(v)?v:'overview';}
function dialog(title,subtitle,body,onSubmit){const d=$('#dialog');d.innerHTML=`<form><div class="dialog-head"><div><h2 id="dialog-title">${title}</h2><p>${subtitle}</p></div><button type="button" class="icon-btn" aria-label="Close dialog" data-action="dismiss">${icon('close')}</button></div>${body}<p class="form-error" role="alert"></p></form>`;if(!d.open)d.showModal();d.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,submit=e.submitter; if(submit)submit.disabled=true; $('.form-error',f).textContent='';try{await onSubmit(Object.fromEntries(new FormData(f)),f);}catch(err){$('.form-error',f).textContent=err.message;}finally{if(submit)submit.disabled=false;}};return d;}
const submit=text=>`<div class="dialog-actions">${btn('Cancel','dismiss')}<button class="btn primary" type="submit">${text}</button></div>`;
const githubHelp=`<p>Use a <a href="https://github.com/new" target="_blank" rel="noopener noreferrer">private GitHub repository</a> initialized with a README and a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">fine-grained token</a> for that repository. Give it <strong>Contents: Read and write</strong> to sync accounts and trades.</p>`;
function githubFields(repository='',locked=false){
 return field('repository','GitHub repository (owner/name)',repository,'text',`required maxlength="140" autocomplete="off" spellcheck="false" ${locked?'readonly':''}`)+field('token','GitHub personal access token','','password','required maxlength="261" autocomplete="off"');
}
function githubRequired(message){
 workspaceReady=false;$('#dialog').close();$('#dialog').replaceChildren();setFocus('');
 gate('github',message);
}
async function githubConnectionDialog(){
 const status=await api('github/status');
 const d=dialog(status.configured?'Change GitHub token':'Connect GitHub','The token is stored on this PC. A failed check does not replace the old token.',`${githubHelp}${githubFields(status.repository??'',Boolean(status.repository&&status.configured))}${submit('Verify and save token')}`,async body=>{
  await api('github/connect','POST',body);
  d.close();d.replaceChildren();await openWorkspace();toast('GitHub token verified and saved.');
 });
 $('form',d).autocomplete='off';
 d.addEventListener('close',()=>{const input=$('input[name="token"]',d);if(input)input.value='';},{once:true});
}
async function joinGithub(){
 const d=dialog('Connect this PC','The administrator connects this installation once. Members only need their Verdant account.',`${githubHelp}${githubFields()}${installationKey()}${submit('Connect this PC')}`,async body=>{
  if(localSetupKey)body.setupKey=localSetupKey;
  await api('github/join','POST',body);
  localSetupKey=undefined;d.close();d.replaceChildren();
  await switchWorkspace(null);
 });
 const form=$('form',d);form.autocomplete='off';
 d.addEventListener('close',()=>{if(form.isConnected){form.elements.token.value='';if(form.elements.setupKey)form.elements.setupKey.value='';}},{once:true});
}
async function syncGithub(){
 await api('github/sync','POST',{});
 toast('Workspace saved to GitHub.');
}
const installationKey=()=>state.localhost&&localSetupKey?'':field('setupKey','Installation key','','password','required maxlength="512" autocomplete="off"');
function gate(mode,message='',challenge=null){
 const verifying=mode==='verify', register=mode==='register', setup=mode==='setup', pending=mode==='loading', unavailable=mode==='error';
 const title={verify:'Verify access',github:'GitHub connection required',loading:'Connecting to Verdant',error:'Workspace unavailable',register:'Create an account',setup:'Set up admin access',signin:'Sign in to Verdant'}[mode];
 const passwordField=(name,label,fresh=false)=>field(name,label,'','password',`required minlength="12" maxlength="128" autocomplete="${fresh?'new-password':'off'}"`);
 const credentials=verifying?passwordField('password','Second password'):`${field('username',setup?'Your account username':'Username','','text',`required maxlength="${register||setup?48:254}" autocomplete="username" autocapitalize="none" spellcheck="false"`)}${passwordField('password',setup?'Your normal account password':'Password',setup||register)}`;
 const switcher=mode==='signin'?state.registration?btn('Create a paper account','register','quiet'):state.setupAllowed&&!state.localhost?btn('Admin setup','owner-setup','quiet'):'':setup&&state.localhost?'':btn('Back to sign in','signin','quiet');
 const intro=setup?'Set up this workspace and connect a private GitHub repository.':verifying?'Enter the second password to continue.':state.setup?'This workspace is not ready for sign-in yet.':'Sign in with your account username and password.';
 const connect=setup&&state.joinAllowed?`<p>Already set up this workspace on another PC?</p>${btn('Connect this PC','github-join','outline')}`:'';
 const usernameTip=register||setup?'<p>New usernames use 3–48 letters, numbers, dots, underscores or hyphens and start with a letter or number.</p>':'';
 const content=mode==='github'?`<p role="alert">${esc(message)}</p>${state.user?.role==='admin'&&state.localhost?btn('Set or change GitHub token','github-connect','primary'):''}${btn('Try again','retry-session','outline')}${btn('Back to sign in','logout','quiet')}`:pending?'<p role="status">Connecting…</p>':unavailable?`<p role="alert">${esc(message)}</p>${btn('Try again','retry-session','outline')}`:`${connect}<p>${intro}</p>${message?`<p role="status">${esc(message)}</p>`:''}<form id="gate-form" autocomplete="off">${credentials}${setup?passwordField('first','First admin password',true)+passwordField('second','Second admin password',true)+installationKey():''}${usernameTip}${setup&&state.localhost?githubHelp+githubFields():''}<p class="form-error" role="alert"></p><button class="btn primary" type="submit">${setup?'Finish setup':verifying?'Verify':register?'Create account':'Sign in'}</button>${switcher}</form>`;
 $('#shell').innerHTML=`<main class="gate"><section class="panel gate-card" aria-labelledby="gate-title"><div class="brand gate-brand"><span class="brand-icon">${icon('logo',23)}</span><span><b>verdant<span>.</span></b><small>TRADING WORKSPACE</small></span></div><h1 id="gate-title">${title}</h1>${content}<p class="gate-note"><span class="live-dot"></span> Paper mode · No live orders</p></section></main>`;
 const form=$('#gate-form');
 if(!form)return;
 let busy=false, pendingEnter=null;
 async function send(action){
  if(busy||!form.isConnected||!(action==='challenge'?form.elements.password.reportValidity():form.reportValidity()))return;
  busy=true;
  const body=Object.fromEntries(new FormData(form));
  if(setup&&state.localhost&&localSetupKey)body.setupKey=localSetupKey;
  if(verifying)body.challenge=challenge;
  for(const control of form.elements)control.disabled=true;
  const error=$('.form-error',form);error.textContent='';
  try{
   const result=await api(`auth/${action}`,'POST',body);
   if(setup){localSetupKey=undefined;state.setup=false;state.setupAllowed=false;state.registration=true;state.joinAllowed=false;gate('signin','Setup complete.');return;}
   if(action==='challenge'){gate('verify','',result.challenge);$('#gate-form input').focus();return;}
   sessionToken=result.token;await openWorkspace();
  }catch(err){
   if(verifying){gate('signin',err.message);return;}
   error.textContent=err.message;for(const control of form.elements)control.disabled=false;busy=false;
  }
 }
 form.onsubmit=e=>{e.preventDefault();clearTimeout(pendingEnter);pendingEnter=null;void send(mode==='signin'?'login':mode);};
 if(mode==='signin'){
  form.addEventListener('input',()=>{clearTimeout(pendingEnter);pendingEnter=null;});
  form.addEventListener('keydown',e=>{
   if(e.key!=='Enter'||e.isComposing||!['username','password'].includes(e.target.name)||e.target.tagName!=='INPUT')return;
   e.preventDefault();
   if(e.repeat||busy)return;
   if(pendingEnter!==null){clearTimeout(pendingEnter);pendingEnter=null;void send('challenge');return;}
   pendingEnter=setTimeout(()=>{pendingEnter=null;void send('login');},450);
  });
 }
}
async function openWorkspace(){
 gate('loading');
 try{
  const session=await api('session');
  state.user=session.user;state.setup=session.setup;state.setupAllowed=session.setupAllowed;state.registration=session.registration;state.localhost=session.localhost;state.joinAllowed=session.joinAllowed;
  if(!state.user){
   sessionToken=null;
   if(!session.setupAllowed||!session.localhost)localSetupKey=undefined;
   if(localSetupKey)gate('setup');
   else if(session.setup&&session.localhost)gate('error','To configure this PC, close the launcher window and reopen Start Trading. Use the browser tab it opens.');
   else gate('signin');
   return;
  }
  if(session.github){githubRequired(session.github);return;}
  state.settings={...defaults,...state.user.settings};
  await refreshWork();
  workspaceReady=true;
  applyAccent();render();refreshIB();if(chainVisible())loadChain(state.symbol);
 }catch(err){workspaceReady=false;if(err.status===428)githubRequired(err.message);else gate('error',err.message);}
}
async function refreshWork(){const [t,p,a,lists,admin]=await Promise.all([api('work/trades'),api('work/plans'),state.user.role==='admin'?api('work/audit'):Promise.resolve({audit:[]}),api('work/collections'),state.user.role==='admin'?api('work/admin'):null]);state.trades=t.trades;state.plans=p.plans;state.audit=a.audit;state.collections=lists.collections;state.admin=admin;}
function switchWorkspace(token){
 workspaceReady=false;sessionToken=token;setFocus('');
 $('#dialog').close();$('#dialog').replaceChildren();$('#toast').classList.remove('visible');
 chainJob++;buildJob++;activeChainKey=null;chainRequest?.abort();quoteRequest?.abort();quoteRequest=null;nextChainPoll=chainFailures=0;
 for(const key of Object.keys(state))delete state[key];
 Object.assign(state,initialState());
 return openWorkspace();
}
function shell(){const links=nav.filter(x=>x[0]!=='settings');const link=([key,glyph,name])=>`<a class="nav-link ${state.view===key?'active':''}" href="#${key}" ${state.view===key?'aria-current="page"':''}>${icon(glyph)}<span>${name}</span>${state.view===key?'<i></i>':''}</a>`;
 $('#shell').innerHTML=`<aside class="sidebar" id="sidebar"><a class="brand" href="#overview"><span class="brand-icon">${icon('logo',23)}</span><span><b>verdant<span>.</span></b><small>TRADING WORKSPACE</small></span></a><div class="workspace"><span class="workspace-icon">${icon('layers',16)}</span><span><b>Paper workspace</b><small>US equities & options</small></span><span class="live-dot"></span></div><div class="nav-label">WORKSPACE</div><nav aria-label="Workspace">${links.map(link).join('')}</nav><div class="nav-label secondary-label">PREFERENCES</div><nav aria-label="Preferences">${link(nav.at(-1))}${state.user?.role==='admin'?link(['audit','shield','Admin ledger'])+link(['admin','shield','Account controls']):''}</nav><div class="sidebar-foot"><div class="paper-note"><span class="live-dot"></span> Paper mode enabled<small>No live orders are placed.</small></div><button data-action="logout" class="identity"><span class="avatar">${esc(state.user.username[0].toUpperCase())}</span><span><b>${esc(state.user.username)}</b><small>${state.user.role==='admin'?'Admin session · Sign out':'Sign out'}</small></span>${icon('chevron',14)}</button></div></aside><div class="page"><header class="topbar"><button class="icon-btn mobile-menu" data-action="menu" aria-label="Toggle navigation" aria-controls="sidebar" aria-expanded="false">${icon('menu')}</button><div class="crumb">Workspace ${icon('chevron',12)} <b>${(nav.find(n=>n[0]===state.view)||['','',state.view==='admin'?'Account controls':'Admin ledger'])[2]}</b></div><div class="top-actions"><form id="symbol-search" class="symbol-search">${icon('search',16)}<input name="symbol" aria-label="Search symbol" placeholder="Search symbol…" maxlength="10" autocomplete="off"><kbd>/</kbd></form><span id="ib-status" class="mode-pill" data-connected="${state.ib.connected}" role="status"><span class="live-dot"></span><span>IB ${esc(state.ib.status.toUpperCase())}</span></span></div></header><main id="main"></main></div>`;}
const heading=(over,title,subtitle,action='')=>`<div class="intro"><div><div class="eyebrow"><span></span>${over}</div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
const newTrade=()=>btn(`${icon('plus',17)} New trade`,'trade','primary');
const panel=(title,sub,extra='')=>`<div class="panel-head"><div><h2>${title}</h2><p>${sub}</p></div>${extra}</div>`;
function stats(){const closed=state.trades.filter(t=>t.exit), total=closed.reduce((a,t)=>a+profit(t),0);return `<div class="stats">${[
 ['wallet','Sizing equity',money(state.settings.equity),'Planning balance',''],['trend','Realized P&L',money(total),closed.length?`${closed.length} closed trades`:'No closed trades',tone(total)],['layers','Open trades',state.trades.length-closed.length,`${state.trades.length} total logged`,''],['target','Win rate',closed.length?`${Math.round(100*closed.filter(t=>profit(t)>0).length/closed.length)}%`:'—','Closed trades only','']
 ].map(([i,l,v,s,t])=>`<article class="stat"><div><span>${l}</span><span class="icon-tile">${icon(i,17)}</span></div><strong class="${t}">${v}</strong><small>${s}</small></article>`).join('')}</div>`;}
function watchlist(){
 const caption=state.mode==='demo'?'Explicit simulation':state.ib.connected?'Interactive Brokers · updates as ticks arrive':'IB offline · Yahoo Finance share prices only, when available';
 return `<section class="panel watch" id="market-watch">${panel('Market watch',caption)}<div class="watch-list">${Object.entries(state.watch).slice(0,6).map(([s,[name,price,p,kind,asOf]],j)=>`<button class="watch-item" data-action="symbol" data-symbol="${s}"><span class="ticker-icon tint${j%4}">${s[0]}</span><span class="watch-name"><b>${s}</b><small>${esc(name)}</small></span><span class="watch-value" ${asOf?`title="As of ${esc(new Date(asOf).toLocaleString())}"`: ''}><b>${money(price)}</b><small class="${p==null?'':tone(p)}">${p==null?esc(kind||'Awaiting IB'):change(p)+' · '+esc(kind||'IBKR')}</small></span></button>`).join('')}</div></section>`;
}
function overview(){return `${heading('TRADING DESK','Trading overview','Build, test, and track every trade in one workspace.',newTrade())}${stats()}<div class="inset tool-row"><a href="#guided" class="btn outline">Start Guided Session</a><a href="#stocks" class="btn outline">Open Stock Desk</a></div><div class="section-label"><span>OPTIONS WORKBENCH</span><a href="#options">Open Options Lab ${icon('arrow',15)}</a></div><div class="workbench"><div id="chain-card"></div><div id="payoff-card"></div></div>${watchlist()}`;}
const nyDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const stockSymbol=()=>state.stockSymbol??'SPY';
function stockQuoteView(){
 const q=state.stockQuote;
 if(state.stockLoading)return 'Loading stock quote…';
 if(!q?.last)return esc(q?.error??'No share quote available. You can still enter a paper fill manually.');
 return `<strong>${money(q.last)}</strong> · ${esc(q.source??'Simulation')} · ${esc(q.status)}${q.observedAt?' · '+esc(new Date(q.observedAt).toLocaleString()):''}
  ${q.bid!=null&&q.ask!=null?`<br>Bid ${money(q.bid)} · Ask ${money(q.ask)}`:''}`;
}
async function refreshStock(){
 const token=sessionToken,symbol=stockSymbol(),mode=state.mode,request={};state.stockLoading=request;
 const patch=()=>{const el=$('#stock-quote');if(el)el.innerHTML=stockQuoteView();};patch();
 let q;
 try{q=await api(`quote?symbol=${encodeURIComponent(symbol)}&mode=${mode}`);}
 catch(error){q={error:error.message};}
 if(token!==sessionToken||state.stockLoading!==request)return;
 state.stockLoading=null;if(symbol===stockSymbol()&&mode===state.mode)state.stockQuote=q;patch();
}
function openStock(raw){
 const symbol=raw.trim().toUpperCase();if(!isSymbol(symbol))throw Error('Enter a valid ticker symbol.');
 state.stockSymbol=symbol;state.stockQuote=null;state.stockLoading=null;
 if(state.view==='stocks')render();else route('stocks');
}
function stocks(){
 const symbol=stockSymbol(),open=state.trades.filter(t=>t.type==='Stock'&&!t.exit);
 return `${heading('EQUITIES & ETFS','Stock Desk','Research a ticker, size a long or short position, and record a paper fill without opening an option chain.',btn('New stock paper trade','stock-trade','primary'))}
 <section class="panel content-panel">${panel(`${esc(symbol)} · share quote`,'Reference prices are not execution prices. Short positions are simulated; borrow and margin are not modeled.')}
 <div class="inset"><form id="stock-search" class="tool-row">${field('symbol','Ticker',symbol,'text','required maxlength="10"')}<button class="btn primary">Load stock</button></form>
 <p id="stock-quote" role="status">${stockQuoteView()}</p><div class="tool-row">${btn('Refresh quote','stock-quote','outline')}${btn('Fundamentals','stock-fundamentals','outline')}${btn('New bracket replay plan','stock-plan','quiet')}</div></div></section>
 <section class="panel content-panel">${panel('Open stock positions','Recorded paper positions across your portfolios.')}
 <div class="inset">${open.length?open.map(t=>`<div class="settings-row"><div><b>${esc(t.symbol)} · ${t.legs[0].qty===1?'Long':'Short'} ${t.qty} shares</b><p>Entry ${money(t.legs[0].premium)} · Stop ${money(t.stop)} · Target ${money(t.target)}</p></div>${btn('Record exit','exit','outline',`data-id="${esc(t.id)}"`)}</div>`).join(''):'No open stock trades.'}</div></section>`;
}
function guided(){
 const day=nyDay(), guide=state.guide?.day===day?state.guide:{day,step:0};state.guide=guide;
 const scan=state.scanSession;
 const today=state.trades.filter(t=>t.entrySnapshot?.entryDateNY===day&&t.entrySnapshot?.method==='manual');
 const link=(label,to)=>`<a class="btn outline" href="#${to}">${label}</a>`;
 const rule=(label,anchor)=>`<a class="btn quiet" target="_blank" rel="noopener noreferrer" href="${sourceLink('STOCK_TRADING',anchor)}">${label}</a>`;
 const steps=[
  ['Set up your workstation',`${esc(ibFeedText())} Current feed: ${state.mode==='demo'?'simulation':'Interactive Brokers'}. Connect Gateway/TWS for scanner history, or use uploaded bars to practice. Optionally refresh VMI fundamentals before a growth screen.`,link('Open Settings','settings')+btn('Retry IB connection','guide-retry','outline')],
  ['Set risk and review market direction',`Planning equity ${money(state.settings.equity)} · Risk ${state.settings.risk}% per trade · Allocation cap ${state.settings.allocation}%. Review open positions and correlated exposure, then check SPY trend, sector strength and scheduled events before choosing long, short or no trade.`,link('Set sizing defaults','settings')+btn('Trade expectancy','expectancy','outline')+link('Review positions','stocks')+rule('Course: market analysis','market-analysis')],
  ['Scan for candidates','Start with a focused preset or watchlist. Split bullish and bearish leads, inspect the trigger date and chart, and discard stale or unconfirmed setups. '+(scan?`${scan.results.length}/${scan.list.length} symbols checked in this tab.`:'No scan run in this tab yet.'),btn('Prepare daily momentum scan','scan-daily','primary')+link('Open scanner or results','scanner')],
  ['Review, size and record a paper trade','Verify the quote, news and entry trigger. Set the invalidation stop and a realistic target; review size, estimated fees and risk. Use the scanner’s Paper ticket to carry evidence, or use the Stock Desk. If nothing qualifies, skip the trade.',link('Review scan results','scanner')+link('Stock Desk','stocks')+link('Options Lab','options')+rule('Course: position sizing','position-sizing')],
  ['Manage and review',`${today.length} paper trade${today.length===1?'':'s'} logged today (New York time). Reassess thesis and stop, record any exit in the journal, and note what worked or why you stayed flat. Ticket stops and targets are notes; use a separate replay plan to simulate a bracket over completed bars.`,link('Open journal','journal')+link('Review replay plans','plans')],
 ];
 const step=steps[guide.step];
 return `${heading('DAILY PAPER WORKFLOW','Guided Session',`${day} · New York trading date · Progress stays in this workspace tab.`)}
 <section class="panel content-panel">${panel(step?`Step ${guide.step+1} of ${steps.length} · ${step[0]}`:'Session reviewed',step?step[1]:'Review your journal or restart the checklist. No live broker orders were submitted.')}
 <div class="inset"><progress value="${guide.step}" max="${steps.length}" aria-label="Guided Session progress"></progress>
 <ol>${steps.map(([title],i)=>`<li ${i===guide.step?'aria-current="step"':''}>${esc(title)}${i<guide.step?' · reviewed':''}</li>`).join('')}</ol>
 <div class="tool-row">${step?.[2]??link('Open journal','journal')}</div><div class="tool-row">${guide.step?btn('Back','guide-step','outline',`data-step="${guide.step-1}"`):''}
 ${step?btn(guide.step===3?'Trade reviewed / stay flat':guide.step===4?'Finish session':'Mark reviewed & continue','guide-step','primary',`data-step="${guide.step+1}"`):btn('Restart checklist','guide-step','outline','data-step="0"')}</div></div></section>`;
}
function expectancyDialog(){
 const input=(key,label,value,min,max)=>field(key,label,value,'number',`required min="${min}" max="${max}"`);
 dialog('Trade expectancy','Stress-test your assumptions in R (one planned unit of risk). This is not a backtest or a forecast.',
  `<div class="form-grid">${input('winRate','Win rate (%)',50,0,100)}${input('winR','Average win (R)',1.5,.01,100)}${input('lossR','Average loss (R)',1,.01,100)}${input('costR','Round-trip cost (R)',.05,0,100)}${input('risk','Equity risk per R (%)',state.settings.risk,.01,100)}${input('losses','Consecutive losses',5,1,100)}</div><p id="expectancy-output" role="status"></p>${submit('Calculate')}`,
  (b,form)=>{const result=tradeExpectancy(Object.fromEntries(Object.entries(b).map(([k,v])=>[k,+v])));$('#expectancy-output',form).textContent=`Net expectancy ${result.expectedR.toFixed(2)} R per trade · Break-even win rate ${result.breakEven.toFixed(1)}% · ${result.drawdown.toFixed(1)}% compounded drawdown after ${b.losses} losses.`;});
}
function optionsView(){return `${heading('STRATEGY TOOLKIT','Options Lab','Explore option chains, build multi-leg strategies, and stress-test their payoff.',newTrade())}<div class="workbench"><div id="chain-card"></div><div id="payoff-card"></div></div>`;}
function render(){
 if(!workspaceReady)return;
 const active=view();if(active!==state.view)setFocus('');state.view=active;shell();
 const content=({overview,guided,stocks,options:optionsView,journal,analytics,plans,settings,audit,admin:workspace.admin,collections:workspace.collections,scanner:workspace.scanner,library:workspace.library,history:workspace.history})[state.view];
 $('#main').innerHTML=`<div class="focus-toolbar">${btn(state.focus==='tab'?'Exit focus':'Focus tab','focus-tab','quiet')}</div>${content()}`;
 renderWorkbench();setFocus(state.focus);
 if(active==='stocks'&&!state.stockQuote&&!state.stockLoading)refreshStock();
 if(active==='settings'&&state.user.role==='admin'&&!state.fundSync&&!state.fundLoading)refreshFundSync();
}
function setFocus(mode=''){
 state.focus=mode;document.body.dataset.focus=mode;
 const button=$('[data-action="focus-tab"]');if(button)button.textContent=mode==='tab'?'Exit focus':'Focus tab';
}
function setupWorkbench(){const c=$('#chain-card');if(!c)return;c.innerHTML=chainView();}
function renderWorkbench(){setupWorkbench();const p=$('#payoff-card');if(p)p.innerHTML=payoffView();}
function chainView(){const c=state.chain, share=state.mode==='auto'&&!state.ib.connected&&state.share?.symbol===state.symbol?state.share:null;
 const tools=`<div class="chain-tools"><form id="chain-search" class="ticker-form">${icon('search',16)}<input aria-label="Underlying symbol" name="symbol" value="${esc(state.symbol)}" maxlength="10" required><button type="submit" aria-label="Load symbol">${icon('arrow',15)}</button></form><label class="sr" for="expiry">Expiration</label><select id="expiry" ${!c?.dates.length?'disabled':''}>${c?.dates.length?c.dates.map(x=>`<option value="${x}" ${x===c.expiry?'selected':''}>${date(x)} · ${Math.ceil(dte(x))} DTE</option>`).join(''):'<option>Expiration</option>'}</select><label class="sr" for="strike-range">Strike range</label><select id="strike-range"><option value="4" ${state.chainRange===4?'selected':''}>Near spot</option><option value="10" ${state.chainRange===10?'selected':''}>Wider</option><option value="9999" ${state.chainRange===9999?'selected':''}>Browse strikes</option></select></div>`;
 let rows='';if(c){const by=new Map();for(const o of c.rows){if(!by.has(o.strike))by.set(o.strike,{});by.get(o.strike)[o.right]=o;}const ks=[...by.keys()].sort((a,b)=>a-b), near=[...ks].sort((a,b)=>Math.abs(a-c.spot)-Math.abs(b-c.spot))[0], j=ks.indexOf(near);const visible=state.chainPage!=null||!c.spot?ks:ks.slice(Math.max(0,j-state.chainRange),j+state.chainRange+1);
 const cell=(o,k)=>o?`<button type="button" class="quote ${state.legs.some(l=>l.id===o.id)?'chosen':''}" data-action="leg" data-id="${esc(o.id)}" ${c.stale||mid(o)===null?'disabled':''} aria-label="Add ${o.right==='C'?'call':'put'} ${k} leg" title="Add leg · IV ${o.iv==null?'—':(o.iv*100).toFixed(1)+'%'} · Δ ${o.delta?.toFixed(3)??'—'} · Γ ${o.gamma?.toFixed(3)??'—'} · Θ ${o.theta?.toFixed(3)??'—'} · Vega ${o.vega?.toFixed(3)??'—'} · OI ${o.oi??'—'} · Volume ${o.volume??'—'}">${o.ask==null?'—':o.ask.toFixed(2)}</button>`:'—';
 rows=`<div class="chain-table scroll"><table><thead><tr class="rights"><th colspan="2">CALLS</th><th class="strike-col"></th><th colspan="2">PUTS</th></tr><tr><th>Bid</th><th>Ask</th><th class="strike-col">Strike</th><th>Bid</th><th>Ask</th></tr></thead><tbody>${visible.map(k=>{const {C,P}=by.get(k);return `<tr ${k===near&&c.spot?'class="atm"':''}><td>${C?.bid?.toFixed(2)??'—'}</td><td>${cell(C,k)}</td><th class="strike-col" scope="row">${k.toFixed(2)}</th><td>${P?.bid?.toFixed(2)??'—'}</td><td>${cell(P,k)}</td></tr>`;}).join('')}</tbody></table></div>`;}
 const controls=c?.totalStrikes&&state.chainRange===9999?`<div class="panel-foot">${btn('Lower strikes','strike-page','quiet',`data-start="${Math.max(0,c.start-c.windowSize)}" ${c.start===0?'disabled':''}`)}<span>Strikes ${c.start+1}–${Math.min(c.start+c.windowSize,c.totalStrikes)} of ${c.totalStrikes}</span>${btn('Higher strikes','strike-page','quiet',`data-start="${c.start+c.windowSize}" ${c.start+c.windowSize>=c.totalStrikes?'disabled':''}`)}</div>`:'';
 const feed=c?.stale?'Stale':c?.source==='Simulated'?'Simulated':c?.dataType||'IBKR';
 const note=c?.stage?`${c.stage}…`:c?.permission&&!c.priced?'IB has not supplied prices. Check market data subscriptions or competing IB sessions.':c&&!c.priced?'Waiting for IB option ticks. Unquoted prices stay blank.':c?.asOf&&c.source!=='Simulated'?`Last IB update ${new Date(c.asOf).toLocaleTimeString()}`:'Choose an ask to add a leg';
 return `<section class="panel chain">${panel('Option chain','Browse calls and puts by expiration.',`<div class="tool-row chain-actions">${btn('Fundamentals','fundamentals','quiet')}${btn('Capture snapshot','snapshot-capture','quiet',c?.priced&&c.spot&&!state.loading&&!c.stale&&!c.partial?'':'disabled')}<span class="soft-pill">${esc(feed.toUpperCase())}</span></div>`)}${tools}<div id="chain-live">${share?`<div class="underlying"><span class="ticker-icon">${esc(share.symbol[0])}</span><div><b>${esc(share.symbol)}</b><small>Yahoo Finance · ${esc(share.quality)} · ${esc(new Date(share.asOf).toLocaleString())} · shares only</small></div><strong>${money(share.price)}</strong><span class="${tone(share.change)}">${change(share.change)}</span></div>`:c?`<div class="underlying"><span class="ticker-icon">${esc(c.symbol[0])}</span><div><b>${esc(c.symbol)}</b><small>${esc(state.watch[c.symbol]?.[0]||'Underlying')}</small></div><strong>${money(c.spot)}</strong><span class="${tone(c.change)}">${change(c.change)}</span></div>`:''}${state.loading?'<div class="loading" role="status">Loading listed contracts…</div>':''}${state.chainError?`<div class="error-box" role="alert">${esc(state.chainError)} ${btn(state.retrying?'Retrying…':'Retry','retry','',state.retrying?'disabled':'')}</div>`:''}${rows}${controls}${c?`<div class="panel-foot"><span>${c.priced??0} of ${c.rows.length} priced · ${esc(c.source)}</span><span>${esc(note)}</span></div>`:''}</div></section>`;
}
function chart(){const c=state.chain, ls=state.legs;if(!c?.spot||!ls.length||ls.some(l=>l.premium==null))return '<div class="chart-empty">Add priced legs to see payoff.</div>';
 const spot=c.spot,{iv,days,range,show}=state.scenario, domains=ls.filter(l=>l.strike).map(l=>l.strike), pad=spot*range/100;
 const lo=Math.max(0,Math.min(spot-pad,...domains.map(x=>x-pad*.25))),hi=Math.max(spot+pad,...domains.map(x=>x+pad*.25));
 const xs=[...new Set([...Array.from({length:81},(_,i)=>lo+(hi-lo)*i/80),...domains])].sort((a,b)=>a-b), mixed=new Set(ls.filter(l=>l.expiry).map(l=>l.expiry)).size>1;
 const first=Math.min(...ls.filter(l=>l.expiry).map(l=>dte(l.expiry)));const a=xs.map(s=>pnl(ls,s,mixed?first:null,iv/100)), b=xs.map(s=>pnl(ls,s,days,iv/100));
 const min=Math.min(0,...a,...(show?b:[])),max=Math.max(0,...a,...(show?b:[])),band=Math.max((max-min)*.12,1), X=s=>63+(s-lo)/(hi-lo)*474,Y=n=>181-(n-min+band)/(max-min+2*band)*167;
 const points=v=>v.map((n,i)=>`${i?'L':'M'}${X(xs[i]).toFixed(1)},${Y(n).toFixed(1)}`).join(' '), line=points(a), zero=Y(0);
 const ticks=Array.from({length:5},(_,i)=>min-band+(max-min+band*2)*i/4), labels=Array.from({length:5},(_,i)=>lo+(hi-lo)*i/4);
 return `<div class="chart-holder"><svg class="payoff-svg" viewBox="0 0 554 218" role="img" aria-label="Payoff plotted against underlying price"><defs><linearGradient id="pfill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient><clipPath id="profit-area"><rect x="63" y="0" width="474" height="${zero}"/></clipPath></defs>${ticks.map(y=>`<line x1="63" x2="537" y1="${Y(y)}" y2="${Y(y)}" class="gridline"/><text x="55" y="${Y(y)+4}" text-anchor="end">${y<0?'−':''}$${Math.abs(y).toFixed(0)}</text>`).join('')}${labels.map(x=>`<line x1="${X(x)}" x2="${X(x)}" y1="14" y2="181" class="gridline"/><text x="${X(x)}" y="204" text-anchor="middle">$${x.toFixed(0)}</text>`).join('')}<line x1="63" x2="537" y1="${zero}" y2="${zero}" class="zero-line"/><line x1="${X(spot)}" x2="${X(spot)}" y1="14" y2="181" class="spot-line"/><path d="${line} L537 ${zero} L63 ${zero}Z" fill="url(#pfill)" clip-path="url(#profit-area)"/>${show?`<path d="${points(b)}" class="model-line"/>`:''}<path d="${line}" class="pay-line"/><circle cx="${X(spot)}" cy="${Y(pnl(ls,spot,mixed?first:null,iv/100))}" r="4" fill="var(--accent)"/><rect x="63" y="14" width="474" height="167" fill="transparent" data-chart data-lo="${lo}" data-hi="${hi}"/></svg><div class="chart-readout" aria-live="polite"></div></div><div class="legend"><span><i></i> ${mixed?'Front expiry estimate':'At expiration'}</span><span><i></i> Scenario mark</span><span><i></i> Current spot</span></div>`;
}
function payoffView(){const ls=state.legs,p=profile(ls),c=state.chain;return `<section class="panel payoff">${panel('Strategy builder','Construct a spread and visualize its risk.',`<div class="tool-row">${btn('Focus payoff','focus-graph','quiet')}${btn(`${icon('bolt',15)} Auto-build`,'build','outline')}</div>`)}<div class="strategy-line"><label><span class="sr">Spread strategy</span><select id="strategy">${opts(Object.keys(presets),state.strategy)}</select></label>${workspace.guideButton('Strategy',state.strategy)}<span class="soft-pill">${ls.length} ${ls.length===1?'LEG':'LEGS'}</span>${btn('Clear','clear','quiet')}</div><div class="chart-wrap"><div class="chart-title"><b>Payoff profile</b>${btn('Exit focus','exit-focus','quiet focus-exit')}<span title="Scenario curve uses a European model, 4% rate, no dividends, and 25% IV where IV is missing. Fees and assignment excluded.">USD per unit · before fees</span></div><div id="graph">${chart()}</div><div class="scenario"><label>Price range <select id="range"><option value="4">±4%</option><option value="8" ${state.scenario.range===8?'selected':''}>±8%</option><option value="15" ${state.scenario.range===15?'selected':''}>±15%</option><option value="30" ${state.scenario.range===30?'selected':''}>±30%</option></select></label><label>Days forward <input id="days" type="number" min="0" max="365" value="${state.scenario.days}"></label><label>IV shift (pp) <input id="iv" type="number" min="-95" max="200" value="${state.scenario.iv}"></label><label class="scenario-toggle" title="Show modeled curve"><input type="checkbox" id="show-model" ${state.scenario.show?'checked':''}> Model</label></div></div><div class="pay-metrics"><div><small>MAX PROFIT</small><b class="positive">${money(p.profit)}</b></div><div><small>MAX LOSS</small><b class="negative">${money(p.loss)}</b></div><div><small>NET ${p.cost!=null&&p.cost<0?'CREDIT':'DEBIT'}</small><b>${money(p.cost==null?null:Math.abs(p.cost))}</b></div></div><div class="leg-summary"><span>${p.breaks.length?`Breakeven: ${p.breaks.map(money).join(' / ')}`:new Set(ls.filter(l=>l.expiry).map(l=>l.expiry)).size>1?'Mixed expiries · risk shown as a model, not a bound':'No breakeven shown'}</span>${btn('Edit legs','edit-legs','quiet','aria-label="Edit spread legs"')}</div><div class="builder-foot"><span>${icon('shield',14)} ${c?.stale?'Stale quote · planning only':'Paper execution only'}</span>${btn(`Review trade ${icon('arrow',15)}`,'spread-trade','primary',ls.length&&!state.loading&&!c?.stale?'':'disabled')}</div></section>`;}
const chainVisible=()=>['overview','options'].includes(state.view);
let marketRequest=null, quoteRequest=null;
function patchChain(prior){
 const target=$('#chain-live');if(!target)return;
 // Leave search, selectors, payoff inputs and dialogs alone during quote refreshes.
 const next=document.createElement('template');next.innerHTML=chainView();
 const actions=$('.chain-actions'), nextActions=$('.chain-actions',next.content);
 const capture=$('[data-action="snapshot-capture"]',actions);
 capture.disabled=$('[data-action="snapshot-capture"]',nextActions).disabled;
 $('.soft-pill',actions).textContent=$('.soft-pill',nextActions).textContent;
 if(prior?.dates.join()!==state.chain?.dates.join()||prior?.expiry!==state.chain?.expiry){
  const expiry=$('#expiry');expiry.replaceChildren(...$('#expiry',next.content).children);expiry.disabled=!state.chain?.dates.length;
 }
 const active=target.contains(document.activeElement)?document.activeElement.dataset:null;
 const scroller=$('.chain-table',target),top=scroller?.scrollTop??0,left=scroller?.scrollLeft??0;
 const live=$('#chain-live',next.content);
 if(target.innerHTML!==live.innerHTML){
  target.replaceChildren(...live.childNodes);
  const table=$('.chain-table',target);if(table){table.scrollTop=top;table.scrollLeft=left;}
  if(active)[...target.querySelectorAll('[data-action]')].find(e=>e.dataset.action===active.action&&e.dataset.id===active.id&&e.dataset.start===active.start)?.focus({preventScroll:true});
 }
 const review=$('[data-action="spread-trade"]');if(review)review.disabled=!state.legs.length||state.loading||Boolean(state.chain?.stale);
 const graph=$('#graph');if(graph&&prior?.spot!==state.chain?.spot&&state.legs.length)graph.innerHTML=chart();
}
async function loadChain(raw,expiry,start=null){
 const symbol=raw.trim().toUpperCase();if(!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)){toast('Enter a valid ticker symbol.');return;}
 const key=`${symbol}/${expiry||''}/${start}/${state.mode}/${state.chainRange}`;if(activeChainKey===key)return;
 activeChainKey=key;const job=++chainJob;buildJob++;
 chainRequest?.abort();quoteRequest?.abort();quoteRequest=null;nextChainPoll=chainFailures=0;
 const request=chainRequest=new AbortController();
 if(state.chain?.symbol!==symbol||(expiry&&state.chain?.expiry!==expiry)){
  state.chain=null;if(state.symbol!==symbol||state.strategy!=='Custom Legs')state.legs=[];
 }
 state.symbol=symbol;state.selectedExpiry=expiry;state.chainPage=start;state.loading=true;state.chainError='';setupWorkbench();
 if(!state.ib.connected)refreshIB();
 const prior=state.chain;
 try{
  const c=await chainData(symbol,expiry,{start,signal:request.signal});if(job!==chainJob)return;
  state.chain=c;state.selectedExpiry=c.expiry;
 }catch(e){if(job===chainJob){state.chainError=e.name==='TimeoutError'?'The option request timed out. Retrying automatically.':e.message;if(state.chain)state.chain={...state.chain,stale:true};}}
 finally{if(job===chainJob){activeChainKey=null;state.loading=false;patchChain(prior);const payoff=$('#payoff-card');if(payoff)payoff.innerHTML=payoffView();}}
 if(job===chainJob)maybeBuild();
}
let attemptingBuild=false;
async function maybeBuild(){
 if(attemptingBuild||state.chain?.partial||state.legs.length||state.strategy==='Custom Legs'||!state.chain?.spot||!state.chain?.priced||state.chain.stale)return;
 if(state.chain.autoBuilt)return;
 const job=chainJob;state.chain.autoBuilt=true;attemptingBuild=true;
 try{await buildSpread();}catch{if(job===chainJob&&state.chain)state.chain.autoBuilt=false;}finally{attemptingBuild=false;}
}
function applyIB(ib){
 state.ib=ib;
 const status=$('#ib-status');if(status){status.dataset.connected=String(ib.connected);status.title=ib.detail||'';const label=status.lastElementChild;const text=`IB ${ib.status.toUpperCase()}`;if(label.textContent!==text)label.textContent=text;}
 const feedStatus=$('#ib-feed-status');if(feedStatus)feedStatus.textContent=ibFeedText();
 if(state.mode==='auto'&&!ib.connected){
  const prior=state.chain;if(prior&&!prior.stale)state.chain={...prior,stale:true};
  state.chainError=ib.detail||'IB disconnected. Retrying automatically.';
  patchChain(prior);
 }
}
async function retryMarket(){
 if(state.mode==='demo'||state.ib.connected)return loadChain(state.symbol,state.selectedExpiry,state.chainPage);
 if(state.retrying)return;
 const token=sessionToken;state.retrying=true;patchChain(state.chain);
 try{const ib=await api('market/retry','POST',{});if(token===sessionToken){applyIB(ib);if(ib.connected)refreshQuotes();}}
 catch(e){if(token===sessionToken)applyIB({status:'Unavailable',connected:false,detail:e.message});}
 finally{if(token===sessionToken){state.retrying=false;patchChain(state.chain);}}
}
async function refreshIB(){
 if(marketRequest||!workspaceReady||document.hidden||state.retrying)return;
 const token=sessionToken,mode=state.mode,symbol=state.symbol;marketRequest=token;
 try{
  const r=await api(`market?mode=${mode}&symbol=${encodeURIComponent(symbol)}`);if(token!==sessionToken||mode!==state.mode||state.retrying)return;
  const changed=state.ib.connected!==r.ib.connected, oldWatch=state.watch;
  state.watch=r.watch;if(symbol===state.symbol)state.share=r.share;
  applyIB(r.ib);
  const watch=$('#market-watch');if(watch&&(changed||JSON.stringify(oldWatch)!==JSON.stringify(r.watch))){const selected=watch.contains(document.activeElement)?document.activeElement.dataset.symbol:null;watch.outerHTML=watchlist();if(selected)$(`[data-symbol="${selected}"]`,$('#market-watch'))?.focus({preventScroll:true});}
  if(changed&&r.ib.connected){reconcilePlans();refreshQuotes();}
 }catch{/* Session handling lives in api(). */}finally{if(marketRequest===token)marketRequest=null;}
}
async function refreshQuotes(){
 if(!workspaceReady||document.hidden||!chainVisible()||state.loading||state.mode!=='auto'||!state.ib.connected||quoteRequest)return;
 if(Date.now()<nextChainPoll)return;
 const job=chainJob, prior=state.chain, symbol=state.symbol, expiry=state.selectedExpiry;
 const request=quoteRequest=new AbortController();
 try{
  const c=await chainData(symbol,expiry,{start:state.chainPage,signal:request.signal});if(chainJob!==job||!workspaceReady)return;
  if(!state.ib.connected)return;
  chainFailures=0;state.chain={...c,autoBuilt:prior?.autoBuilt&&prior.expiry===c.expiry};state.selectedExpiry=c.expiry;state.chainError='';patchChain(prior);maybeBuild();
 }catch(e){if(chainJob===job&&workspaceReady){chainFailures++;state.chainError=e.name==='TimeoutError'?'The option request timed out. Retrying automatically.':e.message;if(prior)state.chain={...prior,stale:true};if(e.message==='Expiration unavailable from IB.'){state.selectedExpiry=null;state.chainPage=null;}patchChain(prior);}}
 finally{if(quoteRequest===request){quoteRequest=null;nextChainPoll=Date.now()+(chainFailures?Math.min(6000,700*2**Math.min(chainFailures,4)):state.chain?.partial?230:700);}}
}
async function buildSpread(overrides={}){
 const c=state.chain;if(!c?.spot||c.stale||c.partial)throw Error('Wait for IB to list the chain and send prices.');
 const name=state.strategy;if(name==='Custom Legs')throw Error('Choose a preset or add custom legs from the chain.');
 const job=++buildJob, target=overrides.target??state.settings.target??c.spot, width=overrides.width??state.settings.width;
 const date2=presets[name].some(x=>x.endsWith(':1:1'))?(overrides.back||c.dates[c.dates.indexOf(c.expiry)+1]):null;
 if(presets[name].some(x=>x.endsWith(':1:1'))&&!date2)throw Error('Select an earlier front expiration.');
 const remote=c.source!=='Simulated';
 const targets=presets[name].map(code=>{const [right,offset]=code.split(':');return right==='S'?target:target+(+offset)*width;});
 const offPage=Math.min(...targets)<(c.rows[0]?.strike??Infinity)||Math.max(...targets)>(c.rows.at(-1)?.strike??0);
 const get=expiry=>chainData(c.symbol,expiry,{anchor:target,background:true});
 let chains=await Promise.all([remote&&offPage?get(c.expiry):c,...(date2?[get(date2)]:[])]);
 for(let i=0;i<18&&remote&&(offPage||date2);i++){
  if(job!==buildJob)return false;
  if(chains.every(x=>!x.partial&&x.priced>=4))break;
  await new Promise(r=>setTimeout(r,350));
  chains=await Promise.all(chains.map((x,i)=>!x.partial&&x.priced>=4?x:get(i===0?c.expiry:date2)));
 }
 if(job!==buildJob)return false;
 if(chains.some(x=>x.partial))throw Error('IB is still listing the strikes for this spread.');
 state.legs=createSpread(name,chains,c.spot,target,width).map(l=>({...l,stale:chains.some(x=>x.expiry===l.expiry&&x.stale)}));
 patchChain(state.chain);const payoff=$('#payoff-card');if(payoff)payoff.innerHTML=payoffView();return true;
}
async function fundamentalsDialog(symbol=state.symbol){
 const d=dialog(`${esc(symbol)} fundamentals`,'Interactive Brokers · company financials and ratios.','<div class="inset" id="fund-data" role="status">Loading IB fundamentals…</div>');
 const el=$('#fund-data',d);
 try{
  const f=await api(`fundamentals?symbol=${encodeURIComponent(symbol)}`);if(!el?.isConnected||!d.open)return;
  if(!f.source){el.textContent=f.message;return;}
  const fmt=v=>typeof v==='number'?v.toLocaleString(undefined,{maximumFractionDigits:4}):String(v??'—');
  const table=rows=>`<div class="scroll"><table class="records"><tbody>${rows.map(([key,value])=>`<tr><th scope="row">${esc(key)}</th><td>${esc(value)}</td></tr>`).join('')}</tbody></table></div>`;
  const summary=Object.entries({...f.data,...f.estimates}).filter(([,v])=>typeof v==='number'||typeof v==='string');
  el.innerHTML=`<p>${esc(f.source)}${f.asOf?' · cached '+esc(new Date(f.asOf).toLocaleString()):''}</p>${table(summary.map(([k,v])=>[k,fmt(v)]))}${Object.entries(f.statements||{}).map(([period,items])=>`<details><summary>${esc(period)} statements</summary>${table(Object.entries(items).flatMap(([key,points])=>points.slice(-8).reverse().map(p=>[`${key} · ${p.end}`,fmt(p.value)])))}</details>`).join('')}`;
 }catch(e){if(el?.isConnected)el.textContent=e.message;}
}
function buildDialog(){const c=state.chain;if(!c){toast('Load an option chain first.');return;}const mixed=presets[state.strategy]?.some(x=>x.endsWith(':1:1'));dialog(`Auto-build ${esc(state.strategy)}`,'Select a strike anchor and width. Listed strikes are snapped to the nearest usable contract.',`<div class="form-grid">${field('target','Anchor / target price',state.settings.target??c.spot,'number','min=".01" required')}${field('width','Strike spacing ($)',state.settings.width,'number','min=".01" required')}${mixed?`<label>Back expiration<select name="back" required>${c.dates.filter(d=>d>c.expiry).map(d=>`<option value="${d}">${date(d)}</option>`).join('')}</select></label>`:''}<label class="check"><input type="checkbox" name="remember">Save anchor and width as defaults</label></div>${submit('Build spread')}`,async b=>{const width=+b.width,target=+b.target;const made=await buildSpread({width,target,back:b.back});if(!made)return;if(b.remember)await saveSettings({...state.settings,width,target});$('#dialog').close();toast('Spread created.');});}
function editLegs(){if(!state.legs.length){toast('Add legs from the option chain first.');return;}const legs=state.legs;dialog('Edit spread legs','Positive quantity buys; negative quantity sells. Premiums are per share.',`<div class="leg-editor">${legs.map((l,i)=>`<div><b>${l.right==='S'?'Shares':`${l.right==='C'?'Call':'Put'} ${money(l.strike)}`} <small>${date(l.expiry)}</small></b>${field('q'+i,'Quantity',l.qty,'number','required min="-100" max="100"')}${field('p'+i,'Premium',l.premium,'number','required min="0"')}${field('v'+i,'IV %',l.iv==null?'':(l.iv*100).toFixed(2),'number','min="0" max="500"')}</div>`).join('')}</div>${submit('Apply changes')}`,b=>{if(legs.some((_,i)=>!Number.isInteger(+b['q'+i])))throw Error('Use whole quantities. Set quantity to zero to remove a leg.');state.legs=legs.map((l,i)=>({...l,qty:+b['q'+i],premium:+b['p'+i],iv:b['v'+i]===''?null:+b['v'+i]/100})).filter(l=>l.qty);state.strategy='Custom Legs';$('#dialog').close();renderWorkbench();});}
const recentPAM=()=>[...new Set([...Object.keys(libraryEntries.PAM),...state.trades.flatMap(t=>t.entries.filter(e=>e.kind==='PAM').map(e=>e.name))])].sort();
const technical=Object.keys(libraryEntries.Technical);
const adminFields=()=>state.user?.role==='admin'?`<details><summary>Administrator: historical effective time</summary><div class="form-grid">${field('effective','Effective time (local)','','datetime-local')}${field('reason','Audit reason','','text','maxlength="500"')}</div></details>`:'';
const effective=b=>b.effective?{effective:new Date(b.effective).toISOString(),reason:b.reason}:{};
function tradeDialog(options=false,evidence=null,stock=null){
 const c=evidence||stock||state.chain?.stale?null:state.chain, ls=evidence||stock?[]:[...state.legs], s=state.settings;
 const d=dialog(stock?'New stock paper trade':'New paper trade','Enter a simulated fill, review the size, and confirm. Stops and targets on this ticket are journaled, not submitted.',`<div class="form-grid triple"><label>Trade strategy type<select name="type">${opts(stock?['Stock']:['Stock','Options'],options?'Options':'Stock')}</select></label>${field('symbol','Symbol',evidence?.symbol??stock?.symbol??state.symbol,'text','required maxlength="10"')}<label>Stock direction<select name="side">${opts(['Long','Short'],evidence?.direction==='Bearish'?'Short':'Long')}</select></label></div><div class="spread-ticket"></div><div class="form-grid triple stock-fields">${field('price','Entry price',stock?undefined:evidence?.bars?.at(-1)?.close??c?.spot,'number','min=".01"')}${field('stop','Stop price',c?.spot?+(c.spot*.98).toFixed(2):'','number','min=".01"')}${field('target','Target price','','number','min=".01"')}</div>${stock?.last>0?`<p class="scan-muted">${esc(stock.symbol)} reference ${money(stock.last)} · ${esc(stock.status)}${stock.observedAt?' · '+esc(new Date(stock.observedAt).toLocaleString()):''}. Reference only. <button class="btn quiet" type="button" id="copy-stock-reference">Use as paper fill</button></p>`:evidence?'<p class="scan-muted">The scanner entry reference is a historical close, not a current quote.</p>':''}<fieldset class="entry-box"><legend>Trade entry type <small>Choose one or combine methods</small></legend><div class="form-grid triple"><label><span class="check"><input type="checkbox" name="pam" ${evidence?.kind==='PAM'?'checked':''}> PAM</span><input name="pamName" list="pam-options" placeholder="Select or type PAM setup" maxlength="120" value="${esc(evidence?.kind==='PAM'?evidence.name:'')}" ${evidence?.kind==='PAM'?'required':'disabled'}><datalist id="pam-options">${recentPAM().map(t=>`<option value="${esc(t)}">`).join('')}</datalist></label><label><span class="check"><input type="checkbox" name="tech" ${evidence?.kind==='Technical'?'checked':''}> Technical</span><input name="techName" list="technical" placeholder="Select or type setup" maxlength="120" value="${esc(evidence?.kind==='Technical'?evidence.name:'')}" ${evidence?.kind==='Technical'?'required':'disabled'}><datalist id="technical">${technical.map(t=>`<option value="${t}">`).join('')}</datalist></label><label><span class="check"><input type="checkbox" name="custom"> Custom</span><input name="customName" placeholder="Describe your setup" maxlength="120" disabled></label></div></fieldset><details open><summary>Position size & risk</summary><div class="form-grid triple">${field('equity','Planning equity',s.equity,'number','min="1" max="1000000000" required')}${field('risk','Risk %',s.risk,'number','min=".01" max="100" required')}${field('allocation','Allocation cap %',s.allocation,'number','min=".01" max="100" required')}${field('qty','Quantity override','','number','min="1"')}${field('riskOverride','Unit risk override ($)','','number','min=".01"')}${field('fee','Total entry fees ($)',s.fee,'number','min="0" max="100000" required')}</div><div class="size-result"></div></details><div class="form-grid"><label>Portfolio<select name="portfolio">${workspace.portfolioOptions(state.portfolioFilter==='*'?undefined:state.portfolioFilter)}</select></label>${field('category','Category','','text','placeholder="e.g. Momentum"')}${field('tags','Tags','','text','placeholder="e.g. earnings, breakout"')}</div><label>Trade thesis & notes<textarea name="notes" maxlength="4000" placeholder="What would invalidate this setup?"></textarea></label>${field('sector','Sector','','text','maxlength="100" placeholder="e.g. Technology"')}${field('industry','Industry','','text','maxlength="100" placeholder="e.g. Semiconductors"')}${field('catalyst','Catalyst','','text','maxlength="100" placeholder="e.g. Earnings beat"')}${field('conditions','Conditions (comma separated)','','text','maxlength="500" placeholder="e.g. high relative volume, sector strength"')}</div>${adminFields()}${submit('Log paper trade')}`,async(b,f)=>{
  const t=calculate(b);if(t.options&&(!c||!ls.length||c.symbol!==b.symbol.toUpperCase().trim()))throw Error('Build a spread for this symbol in Options Lab first.');
  if(t.options&&(c.stale||state.chain?.stale||c.source!=='Simulated'&&!state.ib.connected||ls.some(l=>l.stale)))throw Error('Refresh the chain before logging this spread.');
  if(!t.options&&(!(+b.price>0)||(!b.riskOverride&&!(+b.stop>0))||(+b.stop>0&&(b.side==='Long'?+b.stop>=+b.price:+b.stop<=+b.price))))throw Error('Enter an entry price and place the stop on the loss side of the trade.');
  if(!t.options&&!t.validTarget)throw Error('Place the target on the profit side of the entry.');
  const entries=[['pam','PAM'],['tech','Technical'],['custom','Custom']].filter(([k])=>b[k]).map(([k,kind])=>({kind,name:b[k+'Name'].trim()}));
  if(!entries.length||entries.some(e=>!e.name))throw Error('Enter the strategy name for each selected entry method.');
  const qty=b.qty?+b.qty:t.auto;if(!Number.isInteger(qty)||qty<1)throw Error('Quantity is zero or invalid. Set a risk or quantity override.');
  const legs=t.options?ls:[{right:'S',qty:b.side==='Long'?1:-1,multiplier:1,premium:+b.price}];
  await api('work/trades','POST',{symbol:b.symbol.toUpperCase().trim(),type:b.type,strategy:t.options?strategy:`${b.side} Stock`,legs,qty,entries,portfolio:b.portfolio,snapshotMode:state.mode,entryLabels:{sector:b.sector,industry:b.industry,catalyst:b.catalyst,conditions:b.conditions},fee:+b.fee,category:b.category,tags:b.tags,notes:b.notes,spot:t.options?c.spot:+b.price,risk:t.options?(Number.isFinite(t.risk)?t.risk*qty:null):t.plannedLoss,stockSizing:t.options?undefined:sizingInputs(b),stop:t.options?null:+b.stop||null,target:t.options?null:+b.target||null,source:t.options?c.source:'Manual',context:{scanner:evidence,stockReference:stock?.symbol===b.symbol.toUpperCase().trim()?stock:null,sizing:{equity:+b.equity,riskPct:+b.risk,allocation:+b.allocation,quantityOverride:Boolean(b.qty),unitRiskOverride:Boolean(b.riskOverride)},quote:t.options?{asOf:c.asOf,spotTime:c.spotTime??null,expiry:c.expiry,stale:!!c.stale}:null,scenario:t.options?{...state.scenario}:null},...effective(b)});
  await refreshWork();d.close();render();toast('Paper trade logged.');
 });const strategy=state.strategy;
 function sizingInputs(b){return {equity:+b.equity,risk:+b.risk,allocation:+b.allocation,unitRiskOverride:+b.riskOverride||null,quantityOverride:+b.qty||null};}
 function calculate(b){
  if(b.type==='Stock'){
   const result=stockSizing({...sizingInputs(b),side:b.side,price:+b.price,stop:+b.stop,target:+b.target,fee:+b.fee});
   return {...result,options:false,risk:result.unitRisk};
  }
  const options=true,p=profile(ls),risk=b.riskOverride?+b.riskOverride:p.loss;
  const secured=strategy==='Cash-Secured Put'?ls.filter(l=>l.right==='P'&&l.qty<0).reduce((n,l)=>n-l.qty*l.multiplier*l.strike,0):0;
  const stockNotional=ls.filter(l=>l.right==='S'&&l.qty>0).reduce((n,l)=>n+l.qty*l.multiplier*l.premium,0);
  const reserve=Math.max(risk||0,secured,stockNotional,p.cost||0);
  const cap=+b.equity*+b.allocation/100-2*(+b.fee||0), budget=+b.equity*+b.risk/100-2*(+b.fee||0);
  return {options,risk,auto:cap>0&&budget>0?sizeTrade({equity:budget,risk:100,unitRisk:risk,cap,reserve}):0};
 }
 const f=$('form',d);const use=$('#copy-stock-reference',d);if(use)use.onclick=()=>{if(f.elements.symbol.value.trim().toUpperCase()!==stock.symbol){toast('Load a quote for the selected ticker first.');return;}f.elements.price.value=stock.last;recompute();};
 function recompute(){const b=Object.fromEntries(new FormData(f)), t=calculate(b);$('.stock-fields',f).hidden=t.options;f.elements.side.disabled=t.options;$('.spread-ticket',f).innerHTML=t.options?`<div class="info">${ls.length?`${esc(strategy)} · ${ls.length} priced legs for ${esc(c?.symbol)}`:'Build a spread in Options Lab before logging.'}</div>`:'';$('.size-result',f).innerHTML=`Suggested: <b>${t.auto} ${t.options?'strategy units':'shares'}</b> <span>· Unit risk ${money(t.risk)}${b.qty?' · Override active':''}</span>${t.options?'':`<p>Position ${money(t.exposure)} · Estimated loss ${money(t.plannedLoss)} incl. round-trip fees · Target ${t.rewardR==null?'—':t.rewardR.toFixed(2)+'R'}</p>${b.qty&&+b.qty>t.auto?'<p class="scan-warning">Override exceeds automatic size. Check your risk and capital caps.</p>':''}`}`;}
 f.oninput=e=>{if(['pam','tech','custom'].includes(e.target.name)){const target=f.elements[e.target.name+'Name'];target.disabled=!e.target.checked;target.required=e.target.checked;}recompute();};recompute();
}
function closeTrade(id){const t=state.trades.find(x=>x.id===id);if(!t||t.exit)return;const stock=t.type==='Stock', sign=t.legs[0].qty;const d=dialog(`Close ${esc(t.symbol)} paper trade`,stock?'Enter the exit price per share.':'Enter signed closing value in USD per strategy unit, including the 100-share contract multiplier. A debit to close is negative.',`<div class="form-grid">${field('value',stock?'Exit price per share':'Signed close value',stock?t.legs[0].premium:signedValue(t),'number',stock?'min="0" required':'required')}${field('fee','Total exit fees',state.settings.fee,'number','min="0" max="100000" required')}</div><label>Exit notes<textarea name="notes" maxlength="2000"></textarea></label>${adminFields()}${submit('Record exit')}`,async b=>{await api(`work/trades/${id}/close`,'POST',{value:+b.value*(stock?sign:1),fee:+b.fee,notes:b.notes,context:{method:'Manual signed close value'},...effective(b)});await refreshWork();d.close();render();toast('Exit recorded.');});}
function inspectTrade(id){const t=state.trades.find(x=>x.id===id);if(!t)return;dialog(`${esc(t.symbol)} · ${esc(t.strategy)}`,`${date(t.effective)} · ${esc(t.type)} · ${esc(t.source)}`,`<div class="info">${esc(t.notes||'No thesis recorded.')}</div><pre>${esc(JSON.stringify({quantity:t.qty,path:t.entries,category:t.category,tags:t.tags,openValue:signedValue(t),fees:t.fee,risk:t.risk,legs:t.legs,exit:t.exit,context:t.context,entrySnapshot:t.entrySnapshot},null,2))}</pre><div class="tool-row">${workspace.guideButton('Strategy',t.strategy)}${t.entries.map(e=>workspace.guideButton(e.kind,e.name)).join('')}${btn('What if?','trade-scenario','outline',`data-id="${esc(t.id)}"`)}${btn('Done','dismiss')}</div>`,()=>{});}
function journal(){return `${heading('TRADE RECORD','Trade journal','Review decisions, record exits, and export every captured trade.',newTrade())}<section class="panel content-panel">${panel('Recorded trades',`${state.trades.length} entries`,btn('Export JSON','export','outline'))}<div class="filters"><select id="portfolio-filter" aria-label="Portfolio">${workspace.portfolioOptions(state.portfolioFilter??'*',true)}</select><input id="journal-filter" placeholder="Search symbol, entry, strategy, tag…" aria-label="Search journal" value="${esc(state.filter)}"><select id="status-filter" aria-label="Trade status">${opts(['All statuses','Open','Closed'],state.status||'All statuses')}</select><input type="date" id="since" aria-label="Entry from date" value="${esc(state.since)}"><input type="date" id="until" aria-label="Entry through date" value="${esc(state.until)}"></div><div id="journal-rows">${journalRows()}</div></section>`;}
function journalRows(){const f=state.filter.trim().toLowerCase();const rows=state.trades.filter(t=>portfolioMatches(t)&&(!f||[t.symbol,t.type,t.strategy,t.category,t.tags,t.notes,t.entrySnapshot?.company?.name,t.entrySnapshot?.labels?.sector,t.entrySnapshot?.labels?.industry,t.entrySnapshot?.labels?.catalyst,...(t.entrySnapshot?.labels?.conditions||[]),...t.entries.flatMap(e=>[e.kind,e.name])].join(' ').toLowerCase().includes(f))&&(!state.since||t.effective.slice(0,10)>=state.since)&&(!state.until||t.effective.slice(0,10)<=state.until)&&(state.status==='Open'?!t.exit:state.status==='Closed'?!!t.exit:true));
 return rows.length?`<div class="scroll"><table class="records"><thead><tr><th>Symbol / strategy</th><th>Entry setup</th><th>Effective date</th><th>Qty</th><th>Result</th><th>Actions</th></tr></thead><tbody>${rows.map(t=>`<tr><td><b>${esc(t.symbol)}</b><small>${workspace.guideButton('Strategy',t.strategy)} · ${esc(workspace.portfolioName(t.portfolio))}</small></td><td>${t.entries.map(e=>workspace.guideButton(e.kind,e.name)).join(' + ')}</td><td>${date(t.effective)}</td><td>${t.qty}</td><td class="${t.exit?tone(profit(t)):''}">${t.exit?money(profit(t)):'Open'}</td><td>${btn('Details','inspect','quiet',`data-id="${t.id}"`)}${btn('Portfolio','assign-portfolio','quiet',`data-id="${t.id}"`)}${btn('What if?','trade-scenario','quiet',`data-id="${t.id}"`)}${!t.exit?btn('Close','exit','outline',`data-id="${t.id}"`):''}</td></tr>`).join('')}</tbody></table></div>`:empty('No matching trades','Log your next setup or adjust the filters.',newTrade());}
const portfolioMatches=t=>state.portfolioFilter==null||state.portfolioFilter==='*'||(t.portfolio??'')===state.portfolioFilter;
function analytics(){const dimensions={strategy:'Trade strategy',method:'Individual entry type',portfolio:'Portfolio',setup:'Entry method combination',entry:'Named entry setup',symbol:'Symbol',type:'Instrument',category:'Category',tags:'Tags',month:'Entry month',day:'Entry weekday',duration:'Holding time',outcome:'Profit bucket',source:'Data source',...entryDimensions};
 const closed=state.trades.filter(t=>t.exit&&portfolioMatches(t)&&(!state.analyticsSince||t.effective.slice(0,10)>=state.analyticsSince)&&(!state.analyticsUntil||t.effective.slice(0,10)<=state.analyticsUntil));const wins=closed.filter(t=>profit(t)>0).length,losses=closed.filter(t=>profit(t)<0).length;const share=(count,total)=>total?`${count} (${(100*count/total).toFixed(0)}%)`:'—';const groups=new Map();for(const t of closed){const days=(Date.parse(t.exit.effective)-Date.parse(t.effective))/DAY;const values=Object.hasOwn(entryDimensions,state.group)?entryGroups(t.entrySnapshot,state.group):{method:t.entries.map(e=>e.kind),portfolio:[workspace.portfolioName(t.portfolio)],setup:[t.entries.map(e=>e.kind).sort().join(' + ')],entry:t.entries.map(e=>`${e.kind}: ${e.name}`),tags:[...new Set(t.tags.split(',').map(x=>x.trim()).filter(Boolean))],month:[t.effective.slice(0,7)],day:[new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:'UTC'}).format(new Date(t.effective))],duration:[days<1?'Under 1 day':days<7?'1–6 days':days<31?'7–30 days':'31+ days'],outcome:[profit(t)>0?'Winner':profit(t)<0?'Loser':'Breakeven']}[state.group]||[t[state.group]];for(const key of values.length?values:['Untagged']){const k=key||'Uncategorized';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(t);}}
 const results=[...groups].sort((a,b)=>b[1].length-a[1].length);const closedSorted=[...closed].sort((a,b)=>a.exit.effective.localeCompare(b.exit.effective));let running=0,peak=0,dd=0;const series=closedSorted.map(t=>{running+=profit(t);peak=Math.max(peak,running);dd=Math.max(dd,peak-running);return running;});
 const curve=series.length?`<div class="history-curve"><div class="tool-row"><span>Realized P&L curve · Max drawdown ${money(dd)}</span>${btn('Focus chart','focus-analytics','quiet')}${btn('Exit focus','exit-focus','quiet focus-exit')}</div><svg viewBox="0 0 750 110" role="img" aria-label="Cumulative realized profit and loss"><path class="pay-line" d="${[0,...series].map((p,i)=>`${i?'L':'M'}${10+i/series.length*730},${100-(p-Math.min(0,...series))/Math.max(1,Math.max(0,...series)-Math.min(0,...series))*90}`).join(' ')}"/></svg></div>`:'';
 return `${heading('STRATEGY REVIEW','Trading analytics','Compare outcomes across entry methods, strategies, tags, and time windows. Filters apply to the breakdown and curve.')}${stats()}<section class="panel content-panel">${panel('Performance breakdown','Realized results after fees. Winner and loser shares use the selected dates and portfolio. Entry methods, named setups and tags can overlap; do not sum those rows.')}<div class="filters"><label>Portfolio<select id="portfolio-filter">${workspace.portfolioOptions(state.portfolioFilter??'*',true)}</select></label><label>Group by <select id="group">${Object.entries(dimensions).map(([k,n])=>`<option value="${k}" ${state.group===k?'selected':''}>${n}</option>`).join('')}</select></label><label>From <input type="date" id="analytics-since" value="${esc(state.analyticsSince)}"></label><label>Through <input type="date" id="analytics-until" value="${esc(state.analyticsUntil)}"></label></div>${!results.length?empty('No closed trades in this window','Record an exit in the journal to compare your setups.',`<a class="btn outline" href="#journal">Open journal ${icon('arrow',15)}</a>`):`${curve}<div class="scroll"><table class="records"><thead><tr><th>Group</th><th>Trades</th><th>Share of winners</th><th>Share of losers</th><th>Win rate</th><th>Net P&L</th><th>Expectancy</th><th>Profit factor</th><th>Mean R</th><th>Avg hold</th><th>Fees</th></tr></thead><tbody>${results.map(([name,ts])=>{const ps=ts.map(profit), won=ps.filter(p=>p>0),g=won.reduce((a,p)=>a+p,0),l=-ps.filter(p=>p<0).reduce((a,p)=>a+p,0), rs=ts.filter(t=>t.risk>0).map(t=>profit(t)/t.risk);return `<tr><td>${esc(name)}</td><td>${ts.length}</td><td>${share(won.length,wins)}</td><td>${share(ps.filter(p=>p<0).length,losses)}</td><td>${(100*won.length/ts.length).toFixed(1)}%</td><td class="${tone(g-l)}">${money(g-l)}</td><td>${money((g-l)/ts.length)}</td><td>${l?(g/l).toFixed(2):g?'∞':'—'}</td><td>${rs.length?(rs.reduce((a,n)=>a+n,0)/rs.length).toFixed(2):'—'}</td><td>${(ts.reduce((a,t)=>a+Date.parse(t.exit.effective)-Date.parse(t.effective),0)/ts.length/DAY).toFixed(1)} d</td><td>${money(ts.reduce((a,t)=>a+t.fee+t.exit.fee,0))}</td></tr>`;}).join('')}</tbody></table></div>`}</section>`;
}
function plans(){return `${heading('RULE-BASED EXECUTION','Automation','Plan stock entries, stops and targets, then replay completed sessions.',btn(`${icon('plus',17)} New plan`,'plan','primary'))}<section class="panel content-panel">${panel('Execution plans','Paper only · historical bars cannot prove intraday fill timing.')}<div class="info inset">A long entry triggers at or below its limit; a short entry at or above it. Exits start the next session. If both exits touch on one bar, the stop takes priority. With IB connected, opted-in plans reconcile completed sessions when you return and periodically while this page is open. No broker orders are placed.</div>${!state.plans.length?empty('No active plans','Save a trade plan to preview or record estimated historical fills.',btn('Create plan','plan','outline')):`<div class="scroll"><table class="records"><thead><tr><th>Symbol</th><th>From</th><th>Entry</th><th>Stop</th><th>Target</th><th>Shares</th><th>Mode</th><th>Action</th></tr></thead><tbody>${state.plans.map(p=>`<tr><td><b>${esc(p.symbol)}</b><small>${p.side}</small></td><td>${date(p.from)}</td><td>${money(p.entry)}</td><td>${money(p.stop)}</td><td>${money(p.target)}</td><td>${p.qty}</td><td>${p.enabled?(state.ib.connected?'Auto reconcile':'Apply when run'):'Preview only'}${p.trade?' · Started':''}</td><td>${btn('Run / preview','run-plan','outline',`data-id="${p.id}"`)}</td></tr>`).join('')}</tbody></table></div>`}</section>`;}
function planDialog(symbol=state.symbol,from=nyDay()){const c=state.chain?.symbol===symbol&&!state.chain?.stale?state.chain:null,s=state.settings;const d=dialog('New execution plan','Size a stock position from the stop distance or override the share count.',`<div class="form-grid triple">${field('symbol','Symbol',symbol,'text','required maxlength="10"')}<label>Side<select name="side">${opts(['long','short'],'long')}</select></label>${field('from','Start date',from,'date','required')}${field('entry','Entry limit',c?.spot,'number','min=".01" required')}${field('stop','Stop',c?.spot?+(c.spot*.98).toFixed(2):'','number','min=".01" required')}${field('target','Target',c?.spot?+(c.spot*1.04).toFixed(2):'','number','min=".01" required')}${field('qty','Shares override','','number','min="1"')}${field('equity','Planning equity',s.equity,'number','min="1" max="1000000000" required')}${field('risk','Risk %',s.risk,'number','min=".01" max="100" required')}${field('allocation','Allocation cap %',s.allocation,'number','min=".01" max="100" required')}${field('fee','Fee per fill',s.fee,'number','min="0" max="100000" required')}</div><label class="check"><input type="checkbox" name="enabled"> Allow estimated paper fills (auto-reconcile on return if IB is connected)</label>${submit('Save plan')}`,async b=>{await api('work/plans','POST',{symbol:b.symbol.toUpperCase().trim(),side:b.side,from:b.from,entry:+b.entry,stop:+b.stop,target:+b.target,equity:+b.equity,risk:+b.risk,allocation:+b.allocation,fee:+b.fee,qty:b.qty?+b.qty:null,enabled:!!b.enabled});await refreshWork();d.close();render();toast('Plan created.');});}
function runPlan(id){const p=state.plans.find(x=>x.id===id);if(!p)return;dialog(`Replay ${esc(p.symbol)}`,'Use the configured provider or upload completed daily bars as JSON.',`<label>Daily bars (leave blank to fetch from IB)<textarea name="bars" rows="5" placeholder='[{"date":"YYYY-MM-DD","open":100,"high":105,"low":95,"close":102}]'></textarea></label>${p.enabled?'<label class="check"><input name="apply" type="checkbox"> Record eligible estimated fills</label>':''}<div class="run-result" aria-live="polite"></div>${submit('Run replay')}`,async(b,f)=>{let bars;if(b.bars.trim()){try{bars=JSON.parse(b.bars);}catch{throw Error('Daily bars must be valid JSON.');}}const r=await api(`work/plans/${id}/run`,'POST',{bars,apply:!!b.apply});$('.run-result',f).textContent=`${r.note}${r.entry?` Entry: ${r.entry.date} ${money(r.entry.price)}.`:''}${r.exit?` ${r.exit.reason}: ${r.exit.date} ${money(r.exit.price)}.`:''}`;await refreshWork();render();});}
function applyAccent(){document.documentElement.dataset.accent=state.settings.accent;}
async function saveSettings(s){state.settings=(await api('work/settings','PUT',s)).settings;applyAccent();}
const ibFeedText=()=>state.ib.detail||(state.ib.connected?'IB is connected. Live or delayed status depends on your IB subscriptions.':'Open IB Gateway or TWS on this PC and enable its read-only socket API.');
function fundSyncView(){
 const job=state.fundSync;
 return `<p role="status">${esc(job?.detail??(job?'Ready to refresh the S&P 500 cache. Use your IBKR paper username in the window VMI opens.':'Checking local VMI installation…'))}${job?.finishedAt?' · '+esc(new Date(job.finishedAt).toLocaleString()):''}</p>
 ${btn('Force sync & open IBKR sign-in','fund-sync','outline',` ${!job||['unavailable','running'].includes(job.status)||state.fundLoading?'disabled':''}`)}`;
}
async function refreshFundSync(start=false){
 if(state.fundLoading||state.user?.role!=='admin')return;
 const token=sessionToken;state.fundLoading=true;
 const patch=()=>{const el=$('#fund-sync-status');if(el)el.innerHTML=fundSyncView();};
 if(start)patch();
 try{const result=await api('fundamentals/sync',start?'POST':'GET',start?{}:undefined);if(token===sessionToken)state.fundSync=result;}
 catch(error){if(token===sessionToken)state.fundSync={status:start?'failed':'unavailable',detail:error.message};}
 finally{if(token===sessionToken){state.fundLoading=false;patch();}}
}
setInterval(()=>{if(workspaceReady&&state.view==='settings'&&state.fundSync?.status==='running')refreshFundSync();},3500);
function settings(){const s=state.settings;return `${heading('WORKSPACE PREFERENCES','Settings','Customize your appearance and set defaults you can override on each trade.')}
 <section class="panel content-panel settings-panel">${panel('Trading defaults & appearance','Saved to your workspace.')}<form id="settings-form" class="inset"><div class="form-grid triple">${field('equity','Planning equity (USD)',s.equity,'number','min="1" max="1000000000" required')}${field('risk','Risk per trade (%)',s.risk,'number','min=".01" max="100" required')}${field('allocation','Allocation cap (%)',s.allocation,'number','min=".01" max="100" required')}${field('width','Strike spacing (USD)',s.width,'number','min=".01" max="10000" required')}${field('target','Default strike anchor (optional)',s.target,'number','min=".01" max="1000000"')}${field('fee','Default trade fees (USD)',s.fee,'number','min="0" max="1000" required')}</div><div class="settings-row"><label>Accent color<select name="accent">${Object.entries(accents).map(([value,name])=>`<option value="${value}" ${s.accent===value?'selected':''}>${name}</option>`).join('')}</select></label></div><label class="check"><input type="checkbox" name="autoCapture" ${s.autoCapture!==false?'checked':''}> Automatically archive viewed provider option chains</label><button class="btn primary" type="submit">Save preferences</button></form></section><section class="panel content-panel settings-panel">${panel('Data & account','This workspace never routes orders to a broker.')}<div class="inset"><div class="settings-row"><div><b>Market data</b><p id="ib-feed-status">${ibFeedText()}</p></div><select id="feed" aria-label="Market data feed"><option value="auto">Interactive Brokers</option><option value="demo" ${state.mode==='demo'?'selected':''}>Simulation</option></select></div><div class="settings-row"><div><b>${esc(state.user.username)}</b><p>Your records are isolated from other accounts.</p></div>${btn('Sign out','logout','outline')}</div></div></section>${state.user.role==='admin'?`<section class="panel content-panel settings-panel">${panel('IBKR fundamentals via VMI','Runs on the Trading PC. VMI owns the browser login and cache; this app never asks for your IBKR password.')}
 <div class="inset" id="fund-sync-status">${fundSyncView()}</div></section>`:''}`;}
function audit(){return `${heading('ADMINISTRATION','Admin ledger','Inspect recorded actions and the reasons behind backdated orders.')}
<section class="panel content-panel">${panel('Audit trail','Only visible to administrators in their own workspace.')}${state.user?.role!=='admin'?empty('Administrative access required','This ledger is not visible to member accounts.'):!state.audit?.length?empty('No administrative entries','Backdate a paper trade or exit with a reason to populate this ledger.'):`<div class="scroll"><table class="records"><thead><tr><th>Recorded</th><th>Actor</th><th>Action</th><th>Reason</th><th>Snapshot</th></tr></thead><tbody>${state.audit.map(a=>`<tr><td>${esc(a.recorded)}</td><td>${esc(a.actor_username??a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.reason)}</td><td><details><summary>View</summary><pre>${esc(JSON.stringify(JSON.parse(a.snapshot),null,2))}</pre></details></td></tr>`).join('')}</tbody></table></div>`}</section>`;}
function exportTrades(){const url=URL.createObjectURL(new Blob([JSON.stringify({exported:new Date().toISOString(),trades:state.trades,plans:state.plans,collections:state.collections,settings:state.settings},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='verdant-paper-journal.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const workspace=workspaceUI({state,$,esc,btn,field,panel,heading,dialog,submit,api,render,route,toast,profit,refreshWork,tradeDialog,switchWorkspace,openStock,openScanChain:(symbol,expiry)=>{route('options');loadChain(symbol,expiry);}});
const actions={...workspace.actions,'fund-sync':()=>refreshFundSync(true),'stock-quote':()=>refreshStock(),'stock-plan':()=>planDialog(stockSymbol()),
 'stock-trade':()=>tradeDialog(false,null,{...state.stockQuote,symbol:stockSymbol()}),'stock-fundamentals':()=>fundamentalsDialog(stockSymbol()),
 'guide-step':e=>{state.guide.step=+e.dataset.step;render();$('#main h1')?.setAttribute('tabindex','-1');$('#main h1')?.focus();},
 'expectancy':expectancyDialog,
 'guide-retry':async()=>{if(!state.ib.connected){const token=sessionToken;const ib=await api('market/retry','POST',{});if(token===sessionToken)applyIB(ib);}if(state.view==='guided')render();},'focus-tab':()=>setFocus(state.focus==='tab'?'':'tab'),'focus-graph':()=>{setFocus('payoff');$('.chart-wrap .focus-exit')?.focus();},'focus-analytics':()=>{setFocus('analytics');$('.history-curve .focus-exit')?.focus();},'exit-focus':()=>setFocus(''),menu:e=>e.setAttribute('aria-expanded',String($('#sidebar').classList.toggle('mobile-open'))),signin:()=>gate('signin'),register:()=>gate('register'),'owner-setup':()=>gate('setup'),'github-join':joinGithub,'github-sync':syncGithub,'github-connect':githubConnectionDialog,'retry-session':openWorkspace,dismiss:()=>$('#dialog').close(),logout:async()=>{try{await api('auth/logout','POST',{});}finally{sessionToken=null;workspaceReady=false;gate('loading');location.reload();}},retry:retryMarket,fundamentals:()=>fundamentalsDialog(),'strike-page':e=>loadChain(state.symbol,state.selectedExpiry,+e.dataset.start),symbol:e=>{route('options');loadChain(e.dataset.symbol);},build:buildDialog,clear:()=>{buildJob++;state.legs=[];state.strategy='Custom Legs';renderWorkbench();},'edit-legs':editLegs,leg:e=>{const o=state.chain?.rows.find(l=>l.id===e.dataset.id);if(!o||state.chain?.stale||mid(o)===null){toast('This contract has no usable premium.');return;}if(state.legs.length>=12&&!state.legs.some(l=>l.id===o.id)){toast('You can add up to 12 legs.');return;}state.legs=state.legs.some(l=>l.id===o.id)?state.legs.filter(l=>l.id!==o.id):[...state.legs,{...o,qty:1,premium:mid(o)}];state.strategy='Custom Legs';renderWorkbench();},trade:()=>tradeDialog(),'spread-trade':()=>tradeDialog(true),inspect:e=>inspectTrade(e.dataset.id),exit:e=>closeTrade(e.dataset.id),plan:()=>planDialog(state.symbol,new Date(Date.now()-7*DAY).toISOString().slice(0,10)),'run-plan':e=>runPlan(e.dataset.id),export:exportTrades};
document.addEventListener('click',async e=>{const target=e.target.closest('[data-action]');if(!target||target.disabled)return;try{await actions[target.dataset.action]?.(target);}catch(err){toast(err.message);}});
document.addEventListener('submit',async e=>{const f=e.target;if(!['symbol-search','stock-search','chain-search','settings-form','scan-form','snapshot-form'].includes(f.id))return;e.preventDefault();const b=Object.fromEntries(new FormData(f));try{if(f.id==='stock-search'||f.id==='symbol-search'&&state.view!=='options')openStock(b.symbol);else if(f.id==='scan-form')await workspace.runScan();else if(f.id==='snapshot-form')await workspace.loadSnapshots(b.symbol.trim().toUpperCase());else if(f.id==='settings-form'){await saveSettings({equity:+b.equity,risk:+b.risk,allocation:+b.allocation,width:+b.width,fee:+b.fee,target:b.target?+b.target:null,accent:b.accent,autoCapture:!!b.autoCapture});toast('Preferences saved.');}else{if(f.id==='symbol-search')route('options');await loadChain(b.symbol);}}catch(err){toast(err.message);}});
document.addEventListener('change',async e=>{const t=e.target;try{workspace.scanChange(t);switch(t.id){case'guide-family':workspace.filterGuides();break;case'portfolio-filter':state.portfolioFilter=t.value;render();$('#portfolio-filter')?.focus();break;case'expiry':await loadChain(state.symbol,t.value);break;case'strike-range':state.chainRange=+t.value;await loadChain(state.symbol,state.selectedExpiry);$('#strike-range')?.focus();break;case'strategy':state.strategy=t.value;if(state.strategy!=='Custom Legs')await buildSpread();else buildJob++;break;case'range':case'days':case'iv':case'show-model':state.scenario= {range:+$('#range').value,days:Math.min(365,Math.max(0,+$('#days').value)),iv:Math.min(200,Math.max(-95,+$('#iv').value)),show:$('#show-model').checked};$('#graph').innerHTML=chart();break;case'group':state.group=t.value;render();$('#group')?.focus();break;case'analytics-since':state.analyticsSince=t.value;render();break;case'analytics-until':state.analyticsUntil=t.value;render();break;case'status-filter':state.status=t.value;$('#journal-rows').innerHTML=journalRows();break;case'since':state.since=t.value;$('#journal-rows').innerHTML=journalRows();break;case'until':state.until=t.value;$('#journal-rows').innerHTML=journalRows();break;case'feed':state.mode=t.value;state.stockQuote=null;state.chain=null;state.legs=[];state.selectedExpiry=null;state.chainPage=null;chainJob++;buildJob++;activeChainKey=null;chainRequest?.abort();quoteRequest?.abort();quoteRequest=null;nextChainPoll=chainFailures=0;refreshIB();if(chainVisible())await loadChain(state.symbol);break;}}catch(err){if(t.id==='strategy'){state.legs=[];renderWorkbench();}toast(err.message);}});
document.addEventListener('input',e=>{if(e.target.id==='guide-filter')workspace.filterGuides();if(e.target.id==='journal-filter'){state.filter=e.target.value;$('#journal-rows').innerHTML=journalRows();}});
document.addEventListener('pointermove',e=>{const v=e.target.closest('[data-chart]');if(!v)return;const box=v.getBoundingClientRect(), lo=+v.dataset.lo,hi=+v.dataset.hi,x=lo+(hi-lo)*Math.max(0,Math.min(1,(e.clientX-box.left)/box.width));const el=$('.chart-readout');if(el){el.textContent=`Spot ${money(x)} · Model ${money(pnl(state.legs,x,state.scenario.days,state.scenario.iv/100))}`;}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.focus&&!$('#dialog').open){setFocus('');return;}if(e.key==='Escape'&&$('#sidebar')?.classList.contains('mobile-open')){$('.mobile-menu').click();$('.mobile-menu').focus();}
 if(workspaceReady&&e.key==='/'&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)&&!$('#dialog').open){e.preventDefault();$('#symbol-search input')?.focus();}});
let reconciling=false;
async function reconcilePlans(){
 if(reconciling||!workspaceReady||!state.ib.connected||document.hidden)return;
 reconciling=true;const owner=state.user.username;let changed=0;
 try{for(const p of state.plans.filter(x=>x.enabled&&!state.trades.some(t=>t.id===x.trade&&t.exit))){
  if(!workspaceReady||state.user.username!==owner)break;
  try{const r=await api(`work/plans/${p.id}/run`,'POST',{apply:true});if(r.applied)changed++;}catch{/* Manual replay exposes provider errors without recurring toast noise. */}
 }if(changed&&workspaceReady&&state.user.username===owner){await refreshWork();if(!$('#dialog').open)render();toast(`Estimated fills recorded for ${changed} ${changed===1?'plan':'plans'}.`);}}
 finally{reconciling=false;}
}
setInterval(reconcilePlans,180000);
setInterval(refreshIB,2000);
setInterval(refreshQuotes,250);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshIB();refreshQuotes();reconcilePlans();}});
window.addEventListener('hashchange',()=>{render();if(workspaceReady&&chainVisible()&&!state.chain&&state.mode==='demo')loadChain(state.symbol);else refreshQuotes();window.scrollTo(0,0);});
window.addEventListener('pagehide',()=>{
 if(sessionToken){
  fetch('/api/auth/logout',{method:'POST',headers:{authorization:`Bearer ${sessionToken}`},credentials:'omit',keepalive:true}).catch(()=>{});
  sessionToken=null;workspaceReady=false;$('#dialog').close();gate('loading');
 }
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
openWorkspace();
