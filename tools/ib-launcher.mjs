import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { access, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { watch } from '../src/market.js';

const windows=process.platform==='win32';
const local='127.0.0.1';
const routes=new Set(['/status','/quotes','/history','/chain','/fundamentals','/retry']);
const describe=(phase,detail)=>({connected:false,status:phase,detail});
const exists=path=>access(path).then(()=>true,()=>false);

export async function serveIB(root,env,{spawnProcess=spawn}={}){
 const secret=randomBytes(32).toString('hex'), authorization=`Bearer ${secret}`;
 const ibEnv={...env,PYTHONDONTWRITEBYTECODE:'1',PIP_DISABLE_PIP_VERSION_CHECK:'1',PIP_NO_CACHE_DIR:'1'};
 let bridge,port,bootstrap,restarting,stopped=false,starting;
 let state=describe('Starting','Preparing the local IB bridge.');
 const setState=(phase,detail)=>{state=describe(phase,detail);if(phase==='Unavailable')console.warn(`IB bridge: ${detail}`);};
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
  const imports=['-c','import asyncio, aiohttp, ib_async; from zoneinfo import ZoneInfo; ZoneInfo("America/New_York")'];
  if(!canRun||await readFile(marker,'utf8').catch(()=>'')!==fingerprint||await run(python,imports,12000)!==0){
   setState('Starting','Installing the local IB bridge dependencies. See the Trading window for progress.');
   if(await run(python,['-m','pip','install','-r',requirements],120000)!==0)throw Error('Python dependency installation failed. Check the Trading window for the pip error, then click Retry.');
   if(await run(python,imports,12000)!==0)throw Error('The IB Python dependencies could not be loaded. Check the Trading window for the Python error.');
   await writeFile(marker,fingerprint);
  }
  return python;
 }
 function start(){
  if(stopped||starting||port)return;
  clearTimeout(restarting);restarting=null;
  setState('Starting','Preparing the local IB bridge.');
  starting=(async()=>{
   const python=await prepare();
   const paths=[env.IB_VMI_CACHE,env.VMI_DATA_DIR&&resolve(env.VMI_DATA_DIR,'cache','cache.sqlite')].filter(Boolean);
   if(!paths.length)paths.push(...['VMIProject','vmiproject'].map(name=>resolve(root,'..',name,'data','cache','cache.sqlite')));
   let cache='';for(const path of paths)if(await exists(path)){cache=path;break;}
   if(stopped)return;
   const child=bridge=spawnProcess(python,['-u',join(root,'tools','ib-gateway.py')],{
    cwd:root,stdio:['ignore','pipe','inherit'],windowsHide:true,
    env:{...ibEnv,VERDANT_IB_TOKEN:secret,VERDANT_IB_WATCH:Object.keys(watch).join(','),IB_VMI_CACHE:cache}
   });
   await new Promise((resolve,reject)=>{
    const lines=createInterface({input:child.stdout});let ready=false;
    const timer=setTimeout(()=>{child.kill();reject(Error('The IB bridge did not start within 30 seconds. Check the Trading window, then click Retry.'));},30000);
    const finish=()=>{clearTimeout(timer);lines.close();};
    lines.once('line',line=>{
     if(!/^\d{1,5}$/.test(line)||Number(line)<1||Number(line)>65535){child.kill();return;}
     port=Number(line);ready=true;finish();resolve();
    });
    child.once('error',()=>{finish();reject(Error('Could not launch the IB bridge. Check the Trading window, then click Retry.'));});
    child.once('exit',code=>{
     finish();if(bridge===child){bridge=null;port=null;}
     if(!ready){reject(Error(`The IB bridge exited at startup (${code??'stopped'}). Check the Trading window, then click Retry.`));return;}
     if(!stopped){setState('Starting','The IB bridge stopped. Restarting automatically.');restarting=setTimeout(start,1500);}
    });
   });
  })().catch(error=>{if(!stopped)setState('Unavailable',error.message);}).finally(()=>{starting=null;});
 }
 const server=createServer(async(req,res)=>{
  const reply=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
  const header=Buffer.from(req.headers.authorization??'');
  if(header.length!==authorization.length||!timingSafeEqual(header,Buffer.from(authorization)))return reply(401,{error:'Unauthorized.'});
  const path=new URL(req.url,'http://127.0.0.1');
  if(!routes.has(path.pathname)||req.method!==(path.pathname==='/retry'?'POST':'GET'))return reply(404,{error:'Not found.'});
  if(path.pathname==='/retry'&&!port){start();return reply(200,state);}
  if(!port)return path.pathname==='/status'?reply(200,state):reply(503,{error:state.detail});
  try{
   const r=await fetch(`http://${local}:${port}${path.pathname}${path.search}`,{method:req.method,headers:{Authorization:authorization},redirect:'error',signal:AbortSignal.timeout(['/status','/retry'].includes(path.pathname)?1500:35000)});
   reply(r.status,await r.json());
  }catch{
   const unreachable=describe('Unavailable','The IB bridge is not responding. Use Retry to restart it.');
   if(path.pathname==='/retry'){
    const child=bridge;
    if(child){child.kill();return reply(200,describe('Starting','Restarting the local IB bridge.'));}
    start();return reply(200,state);
   }
   return path.pathname==='/status'?reply(200,unreachable):reply(503,{error:unreachable.detail});
  }
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,local,resolve);});
 start();
 return {bindings:['--binding',`IB_BRIDGE_PORT=${server.address().port}`,'--binding',`IB_BRIDGE_SECRET=${secret}`],
  close:()=>{stopped=true;clearTimeout(restarting);bootstrap?.kill();bridge?.kill();return new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}};
}
