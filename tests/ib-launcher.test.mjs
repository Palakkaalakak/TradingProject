import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {copyFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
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
