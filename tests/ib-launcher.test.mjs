import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {copyFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PassThrough} from 'node:stream';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {serveIB} from '../tools/ib-launcher.mjs';

async function until(load,ok){
 for(let i=0;i<60;i++){const result=await load();if(ok(result))return result;await delay(35);}
 assert.fail('Supervisor did not reach the expected state');
}

test('launcher exposes setup failure and Retry recovers without changing the app bindings',async()=>{
 await mkdir('.wrangler',{recursive:true});
 const root=await mkdtemp(join(process.cwd(),'.wrangler','ib-test-'));
 await mkdir(join(root,'.wrangler','ib-venv'),{recursive:true});
 await mkdir(join(root,'tools'));
 await copyFile('tools/ib-requirements.txt',join(root,'tools','ib-requirements.txt'));
 let pythonAvailable=false, restarts=0, retries=0;
 const fake=(_command,args)=>{
  const child=new EventEmitter();child.stdout=new PassThrough();child.stdin=new PassThrough();child.kill=()=>{child.emit('exit',null);child.stdin.end();child.stdout.end();};
  queueMicrotask(()=>{
   if(args[0]==='-u'){
    restarts++;child.stdout.write('{"ready":true}\n');
    const input=createInterface({input:child.stdin});
    input.on('line',line=>{
     const {id,route}=JSON.parse(line);if(route==='retry')retries++;
     child.stdout.write(JSON.stringify({id,status:200,data:{status:'Connected',connected:true}})+'\n');
    });
   }else child.emit('exit',pythonAvailable?0:1);
  });
  return child;
 };
 const manager=await serveIB(root,{}, {spawnProcess:fake});
 const call=async(path='status',method='GET')=>(await manager.handle(new Request(`http://ib.internal/${path}`,{method}))).json();
 try{
  assert.equal((await manager.handle(new Request('http://ib.internal/order',{method:'POST'}))).status,404);
  const failed=await until(call,r=>r.status==='Unavailable');assert.match(failed.detail,/Python 3\.10/);
  pythonAvailable=true;
  assert.equal((await call('retry','POST')).status,'Starting');
  await until(call,r=>r.connected);
  assert.equal(restarts,1);
  assert.equal((await call('retry','POST')).connected,true);assert.equal(retries,1);
 }finally{manager.close();await rm(root,{recursive:true,force:true});}
});


test('VMI sync opens only one upstream CLI job and reports partial cache results',async()=>{
 await mkdir('.wrangler',{recursive:true});
 const root=await mkdtemp(join(process.cwd(),'.wrangler','vmi-test-'));
 const vmi=join(root,'VMI');const win=process.platform==='win32';
 await mkdir(join(vmi,'vmi','data'),{recursive:true});
 await mkdir(join(vmi,'.venv',win?'Scripts':'bin'),{recursive:true});
 await mkdir(join(root,'tools'));await copyFile('tools/ib-requirements.txt',join(root,'tools','ib-requirements.txt'));
 await writeFile(join(vmi,'vmi','data','ib_fundamentals.py'),'');
 await writeFile(join(vmi,'.venv',win?'Scripts':'bin',win?'python.exe':'python'),'');
 await writeFile(join(vmi,'.env'),'VMI_DATA_DIR=local-cache\n');
 let cli,starts=0,settings;
 const fake=(_program,args,opts)=>{
  const child=new EventEmitter();child.stdout=new PassThrough();child.kill=()=>child.emit('close',null);
  if(args.includes('vmi.data.ib_fundamentals')){cli=child;starts++;settings={args,opts};}
  else queueMicrotask(()=>child.emit('exit',1));
  return child;
 };
 const manager=await serveIB(root,{IB_VMI_ROOT:'VMI',IB_PORT:'4001'}, {spawnProcess:fake});
 const call=async(method='GET')=>(await manager.handle(new Request('http://ib.internal/fundamentals-sync',{method}))).json();
 try{
  assert.equal((await call()).status,'ready');
  assert.equal((await call('POST')).status,'running');
  assert.equal((await call('POST')).status,'running');assert.equal(starts,1);
  assert.deepEqual(settings.args,['-u','-m','vmi.data.ib_fundamentals','sync','--sp500']);
  assert.equal(settings.opts.cwd,vmi);assert.equal(settings.opts.env.VMI_DATA_DIR,join(vmi,'local-cache'));
  assert.equal(settings.opts.env.VMI_IB_PORT,'4001');
  cli.stdout.write('Opening the browser: sign in to IBKR\n');
  assert.match((await call()).detail,/sign-in window opening/);
  cli.stdout.write('25/50 tickers\n'+JSON.stringify({statements:30,analyst:35,failed:{ABC:'error'}},null,2)+'\n');
  cli.emit('close',0);
  const result=await call();assert.equal(result.status,'partial');assert.match(result.detail,/30 statement sets, 35 estimate sets/);
 }finally{manager.close();await rm(root,{recursive:true,force:true});}
});
