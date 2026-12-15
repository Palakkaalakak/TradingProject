import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {copyFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {PassThrough} from 'node:stream';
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
 const backend=createServer((req,res)=>{
  if(req.method==='POST'&&req.url==='/retry')retries++;
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({status:'Connected',connected:true}));
 });
 await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));
 const fake=(_command,args)=>{
  const child=new EventEmitter();child.stdout=new PassThrough();child.kill=()=>child.emit('exit',null);
  queueMicrotask(()=>{
   if(args[0]==='-u'){
    restarts++;child.stdout.write(`${backend.address().port}\n`);
   }else child.emit('exit',pythonAvailable?0:1);
  });
  return child;
 };
 const manager=await serveIB(root,{}, {spawnProcess:fake});
 const {IB_BRIDGE_PORT:port,IB_BRIDGE_SECRET:secret}=Object.fromEntries(manager.bindings.filter(x=>x!=='--binding').map(x=>x.split('=')));
 const call=async (path='status',method='GET')=>(await fetch(`http://127.0.0.1:${port}/${path}`,{method,headers:{Authorization:`Bearer ${secret}`}})).json();
 try{
  assert.equal((await fetch(`http://127.0.0.1:${port}/status`)).status,401);
  const failed=await until(call,r=>r.status==='Unavailable');assert.match(failed.detail,/Python 3\.10/);
  pythonAvailable=true;
  assert.equal((await call('retry','POST')).status,'Starting');
  await until(call,r=>r.connected);
  assert.equal(restarts,1);
  assert.equal((await call('retry','POST')).connected,true);assert.equal(retries,1);
 }finally{await manager.close();await new Promise(resolve=>backend.close(resolve));await rm(root,{recursive:true,force:true});}
});
