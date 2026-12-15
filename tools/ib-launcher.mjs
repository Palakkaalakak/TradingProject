import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseEnv } from 'node:util';
import { Response } from 'miniflare';
import { watch } from '../src/market.js';

const windows=process.platform==='win32';
const routes=new Set(['/status','/quotes','/history','/chain','/fundamentals','/retry']);
const describe=(phase,detail)=>({connected:false,status:phase,detail});
const exists=path=>access(path).then(()=>true,()=>false);

export async function serveIB(root,env,{spawnProcess=spawn}={}){
 const ibEnv={...env,PYTHONDONTWRITEBYTECODE:'1',PIP_DISABLE_PIP_VERSION_CHECK:'1',PIP_NO_CACHE_DIR:'1'};
 let bridge,ready=false,bootstrap,restarting,stopped=false,starting,sequence=0;
 const pending=new Map();
 const timeouts={status:1800,retry:1800,quotes:2200,history:24000,fundamentals:14000,chain:32000};
 let state=describe('Starting','Preparing the local IB bridge.');
 const setState=(phase,detail)=>{state=describe(phase,detail);if(phase==='Unavailable')console.warn(`IB bridge: ${detail}`);};
 let syncChild, syncJob;
 const config=(async()=>{
  const local=parseEnv(await readFile(join(root,'.env'),'utf8').catch(()=>''));
  const configured=env.IB_VMI_ROOT||local.IB_VMI_ROOT;
  const candidates=configured?[resolve(root,configured)]:['VMIProject','vmiproject'].map(name=>resolve(root,'..',name));
  let vmiRoot;
  for(const dir of candidates)if(await exists(join(dir,'vmi','data','ib_fundamentals.py'))){vmiRoot=dir;break;}
  const vmi=vmiRoot?parseEnv(await readFile(join(vmiRoot,'.env'),'utf8').catch(()=>'')):{};
  const data=env.VMI_DATA_DIR||local.VMI_DATA_DIR||vmi.VMI_DATA_DIR;
  const dataDir=data?resolve(env.VMI_DATA_DIR||local.VMI_DATA_DIR?root:vmiRoot,data):vmiRoot&&join(vmiRoot,'data');
  const customCache=env.IB_VMI_CACHE||local.IB_VMI_CACHE;
  const cache=customCache?resolve(root,customCache):dataDir?join(dataDir,'cache','cache.sqlite'):'';
  const python=vmiRoot&&join(vmiRoot,'.venv',windows?'Scripts':'bin',windows?'python.exe':'python');
  const broker=Object.fromEntries(['IB_HOST','IB_PORT','IB_CONNECT_TIMEOUT','IB_MARKET_DATA_TYPE','IB_MAX_LINES','IB_CLIENT_ID']
   .map(key=>[key,env[key]??local[key]??(key==='IB_CLIENT_ID'?undefined:env[`VMI_${key}`]??vmi[`VMI_${key}`])]).filter(([,value])=>value!=null));
  const syncClientId=env.IB_VMI_SYNC_CLIENT_ID||local.IB_VMI_SYNC_CLIENT_ID||(broker.IB_CLIENT_ID==='72'?'73':'72');
  return {broker,syncClientId,vmiRoot,dataDir,cache,python:python&&await exists(python)?python:null,
   detachedCache:Boolean(customCache&&(!dataDir||cache!==join(dataDir,'cache','cache.sqlite')))};
 })();
 async function fundamentalsSync(request){
  const {vmiRoot,python,dataDir,detachedCache,broker,syncClientId}=await config;
  const detail=!vmiRoot?'Clone Palakkaalakak/VMIProject beside TradingProject or set IB_VMI_ROOT, then restart Trading.':
   !python?'Run the VMI launcher once to prepare its .venv (including Playwright), then restart Trading.':
   detachedCache?'IB_VMI_CACHE points elsewhere. Remove it or point it at VMI’s cache, then restart Trading.':null;
  if(detail)return Response.json({status:'unavailable',detail});
  if(request.method==='GET'||syncChild||stopped)return Response.json(syncJob??{status:'ready'});
  try{
   const child=syncChild=spawnProcess(python,['-u','-m','vmi.data.ib_fundamentals','sync','--sp500'],{
    cwd:vmiRoot,env:{...ibEnv,VMI_DATA_DIR:dataDir,VMI_IB_CLIENT_ID:syncClientId,
     ...(broker.IB_HOST?{VMI_IB_HOST:broker.IB_HOST}:{}),...(broker.IB_PORT?{VMI_IB_PORT:broker.IB_PORT}:{})},stdio:['ignore','pipe','inherit'],windowsHide:true
   });
   syncJob={status:'running',detail:'Resolving IB contracts. Sign in with your IBKR paper username in the browser VMI opens.'};
   let output='';
   const lines=createInterface({input:child.stdout});
   lines.on('line',line=>{
    output=(output+line+'\n').slice(-131072);
    if(/^Opening the browser/.test(line))syncJob.detail='IBKR sign-in window opening. Complete paper login and any verification there.';
    if(/^\d+\/\d+ tickers$/.test(line))syncJob.detail=`Refreshing: ${line}.`;
   });
   const finish=(code,timedOut=false)=>{
    if(syncChild!==child)return;
    clearTimeout(timer);lines.close();syncChild=null;
    let report;
    try{report=JSON.parse(output.slice(output.lastIndexOf('\n{')+1));}catch{/* Failed CLI or incompatible VMI output. */}
    const statements=Number(report?.statements)||0, estimates=Number(report?.analyst)||0;
    const failed=Object.keys(report?.failed??{}).length;
    const refreshed=code===0&&(statements>0||estimates>0);
    syncJob={status:refreshed?(failed||report.stopped?'partial':'complete'):'failed',finishedAt:new Date().toISOString(),
     detail:refreshed?`${statements} statement sets, ${estimates} estimate sets; ${failed} reported failures.${report.stopped?' IB session ended early.':''}`:
     timedOut?'VMI did not finish before the session timeout. Check the Trading window and try again.':'No refresh confirmed. Check Gateway, the paper login, and the Trading window for VMI output.'};
   };
   const timer=setTimeout(()=>{syncJob.detail='VMI timed out; stopping…';child.kill();},30*60*1000);
   child.once('error',()=>finish(null));child.once('close',code=>{
    if(code!==0&&output)console.warn('VMI fundamentals sync did not finish:',output.trim().slice(-500));
    finish(code,syncJob.detail==='VMI timed out; stopping…');
   });
  }catch{syncChild=null;syncJob={status:'failed',detail:'Could not start VMI. Check the VMI installation.'};}
  return Response.json(syncJob);
 }
 function run(program,args,timeout){
  const child=bootstrap=spawnProcess(program,args,{cwd:root,env:ibEnv,stdio:['ignore','inherit','inherit'],windowsHide:true});
  return new Promise(resolve=>{
   const timer=setTimeout(()=>child.kill(),timeout);
   const finish=code=>{clearTimeout(timer);if(bootstrap===child)bootstrap=null;resolve(code);};
   child.once('error',()=>finish(null));child.once('exit',finish);
  });
 }
 async function prepare(){
  const venv=join(root,'.wrangler','ib-venv');
  const python=join(venv,windows?'Scripts':'bin',windows?'python.exe':'python');
  const requirements=join(root,'tools','ib-requirements.txt');
  const fingerprint=createHash('sha256').update(await readFile(requirements)).digest('hex');
  const marker=join(venv,'.requirements');
  const canRun=await exists(python)&&await run(python,['-c','import sys; sys.exit(sys.version_info < (3,10))'],5000)===0;
  if(!canRun){
   const candidates=env.IB_PYTHON?[[env.IB_PYTHON,[]]]:windows?[['py',['-3']],['python',[]]]:[['python3',[]]];
   let recreated=false;
   for(const [command,args] of candidates){
    if(stopped)throw Error('Launcher closed.');
    if(await run(command,[...args,'-c','import sys; sys.exit(sys.version_info < (3,10))'],5000)!==0)continue;
    if(await run(command,[...args,'-m','venv','--clear',venv],45000)===0){recreated=true;break;}
   }
   if(!recreated)throw Error('Python 3.10+ with venv could not be started. Install Python or set IB_PYTHON to its executable, then click Retry.');
  }
  if(stopped)throw Error('Launcher closed.');
  const imports=['-c','import asyncio, ib_async; from zoneinfo import ZoneInfo; ZoneInfo("America/New_York")'];
  if(!canRun||await readFile(marker,'utf8').catch(()=>'')!==fingerprint||await run(python,imports,12000)!==0){
   setState('Starting','Installing the local IB bridge dependencies. See the Trading window for progress.');
   if(await run(python,['-m','pip','install','-r',requirements],120000)!==0)throw Error('Python dependency installation failed. Check the Trading window for the pip error, then click Retry.');
   if(await run(python,imports,12000)!==0)throw Error('The IB Python dependencies could not be loaded. Check the Trading window for the Python error.');
   await writeFile(marker,fingerprint);
  }
  return python;
 }
 function start(){
  if(stopped||starting||ready)return;
  clearTimeout(restarting);restarting=null;
  setState('Starting','Preparing the local IB bridge.');
  starting=(async()=>{
   const python=await prepare();
   const {broker,cache}=await config;
   if(stopped)return;
   const child=bridge=spawnProcess(python,['-u',join(root,'tools','ib-gateway.py')],{
    cwd:root,stdio:['pipe','pipe','inherit'],windowsHide:true,
    env:{...ibEnv,...broker,VERDANT_IB_WATCH:Object.keys(watch).join(','),IB_VMI_CACHE:cache}
   });
   await new Promise((resolve,reject)=>{
    const lines=createInterface({input:child.stdout});
    const timer=setTimeout(()=>{reject(Error('IB did not initialize within 30 seconds. Check the Trading window, then click Retry.'));child.kill();},30000);
    child.stdin.on('error',()=>{if(bridge===child)child.kill();});
    lines.on('line',line=>{
     let message;try{message=JSON.parse(line);}catch{console.warn('Unexpected output from the IB process.');return;}
     if(message.ready===true){ready=true;clearTimeout(timer);resolve();return;}
     pending.get(message.id)?.(message.status,message.data);
    });
    const ended=error=>{
     clearTimeout(timer);lines.close();
     if(bridge!==child)return;
     const wasReady=ready;bridge=null;ready=false;
     for(const complete of pending.values())complete(503,{error:'The local IB process stopped.'});
     if(!wasReady)reject(error);
     else if(!stopped){setState('Starting','Restarting the local IB connection.');restarting=setTimeout(start,1500);}
    };
    child.once('error',()=>ended(Error('Could not start the IB process. Check the Trading window, then click Retry.')));
    child.once('exit',code=>ended(Error(`IB exited before it was ready (${code??'stopped'}). Check the Trading window, then click Retry.`)));
   });
  })().catch(error=>{if(!stopped)setState('Unavailable',error.message);}).finally(()=>{starting=null;});
 }
 async function handle(request){
  const path=new URL(request.url),route=path.pathname.slice(1);
  const reply=(status,data)=>Response.json(data,{status});
  if(route==='fundamentals-sync'&&['GET','POST'].includes(request.method))return fundamentalsSync(request);
  if(!routes.has(path.pathname)||request.method!==(route==='retry'?'POST':'GET'))return reply(404,{error:'Not found.'});
  if(route==='retry'&&!ready){start();return reply(200,state);}
  if(!ready)return route==='status'?reply(200,state):reply(503,{error:state.detail});
  if(pending.size>=80&&!['status','retry'].includes(route))return reply(429,{error:'IB is busy. Try again shortly.'});
  const child=bridge, id=++sequence;
  return new Promise(resolve=>{
   const finish=(status,data)=>{clearTimeout(timer);pending.delete(id);resolve(reply(status,data));};
   const timer=setTimeout(()=>{
    if(route==='retry'){
     finish(200,describe('Starting','Restarting the local IB connection.'));child.kill();
    }else finish(503,{error:'IB did not respond in time. Click Retry to reconnect.'});
   },timeouts[route]);
   pending.set(id,finish);
   child.stdin.write(JSON.stringify({id,route,params:Object.fromEntries(path.searchParams)})+'\n');
  });
 }
 start();
 return {handle,close:()=>{
  stopped=true;clearTimeout(restarting);bootstrap?.kill();bridge?.kill();syncChild?.kill();
  for(const complete of pending.values())complete(503,{error:'Trading is closing.'});
 }};
}
