import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { watch } from '../src/market.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';
const port = 3000;
const url = `http://${host}:${port}`;
const args = process.argv.slice(2);
const resetAccess = args.includes('--reset-access');

const windows = process.platform === 'win32';
const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' };
const stamp = join(root, 'node_modules', '.verdant-lock');
const wrangler = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

function done(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

async function npm(...args) {
  // Windows npm is a .cmd shim. Only fixed, internal arguments go through cmd.exe.
  const child = windows
    ? spawn('cmd.exe', ['/d', '/c', 'npm.cmd', ...args], { cwd: root, stdio: 'inherit', env })
    : spawn('npm', args, { cwd: root, stdio: 'inherit', env });
  const { code } = await done(child);
  if (code !== 0) throw new Error(`npm ${args.join(' ')} did not complete. Check the output above.`);
}

async function ensureDependencies() {
  const lock = await readFile(join(root, 'package-lock.json'));
  const fingerprint = createHash('sha256').update(lock).update(`${process.version}:${process.platform}:${process.arch}`).digest('hex');
  const previous = await readFile(stamp, 'utf8').catch(() => '');
  const installed = await access(wrangler).then(() => true, () => false);
  if (previous === fingerprint && installed) return;
  console.log('Installing the dependencies from package-lock.json...');
  await npm('ci', '--no-audit', '--no-fund');
  await writeFile(stamp, fingerprint);
}

async function requireFreePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', error => reject(error.code === 'EADDRINUSE'
      ? new Error(`Port ${port} is already in use. Close the existing Trading window or other app first.`)
      : error));
    probe.listen(port, host, () => probe.close(error => error ? reject(error) : resolve()));
  });
}

async function ready() {
  try {
    const res = await fetch(`${url}/api/session`, { signal: AbortSignal.timeout(900) });
    if (!res.ok) return null;
    const body = await res.json();
    return body.localhost === true && typeof body.setupAllowed === 'boolean' ? body : null;
  } catch { return null; }
}

async function openBrowser(target) {
  if (args.includes('--no-browser')) return;
  const [program, openerArgs] = windows ? ['rundll32.exe', ['url.dll,FileProtocolHandler', target]]
    : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]];
  try {
    const { code } = await done(spawn(program, openerArgs, { cwd: root, stdio: 'ignore', windowsHide: true }));
    if (code !== 0) throw new Error('Browser opener returned an error.');
  } catch {
    console.log(`Could not open the default browser automatically. Visit ${target}`);
  }
}

async function machineKey() {
  const dir=join(root,'.wrangler'), secret=join(dir,'verdant-machine.key');
  await mkdir(dir,{recursive:true});
  try { await writeFile(secret,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600}); }
  catch(error) { if(error.code!=='EEXIST')throw error; }
  const key=(await readFile(secret,'utf8')).trim();
  if(!/^[a-f0-9]{64}$/.test(key))throw new Error('The local Verdant machine key is invalid. Restore it or remove it and re-enter your token as administrator.');
  return key;
}

async function startIB(){
  const venv=join(root,'.wrangler','ib-venv');
  const python=join(venv,windows?'Scripts':'bin',windows?'python.exe':'python');
  const requirements=join(root,'tools','ib-requirements.txt');
  const fingerprint=createHash('sha256').update(await readFile(requirements)).digest('hex');
  const marker=join(venv,'.requirements');
  const ibEnv={...env,PYTHONDONTWRITEBYTECODE:'1',PIP_DISABLE_PIP_VERSION_CHECK:'1',PIP_NO_CACHE_DIR:'1'};
  const run=(program,args)=>done(spawn(program,args,{cwd:root,stdio:'inherit',env:ibEnv,windowsHide:true}));
  if(!await access(python).then(()=>true,()=>false)){
    const candidates=windows?[['py',['-3']],['python',[]]]:[['python3',[]]];
    let success=false;
    for(const [program,args] of candidates){
      const result=await run(program,[...args,'-m','venv',venv]).catch(()=>null);
      if(result?.code===0){success=true;break;}
    }
    if(!success)throw Error('Install Python 3.10+ with venv support to use IB data.');
  }
  if(await readFile(marker,'utf8').catch(()=>'')!==fingerprint){
    console.log('Installing the local IB Gateway bridge dependencies (first run only)...');
    const result=await run(python,['-m','pip','install','-r',requirements]);
    if(result.code!==0)throw Error('Could not install the IB Gateway bridge dependencies.');
    await writeFile(marker,fingerprint);
  }
  const secret=randomBytes(32).toString('hex');
  const paths=[env.IB_VMI_CACHE,env.VMI_DATA_DIR&&resolve(env.VMI_DATA_DIR,'cache','cache.sqlite')];
  if(!paths.some(Boolean)){
    paths.push(resolve(root,'..','VMIProject','data','cache','cache.sqlite'),resolve(root,'..','vmiproject','data','cache','cache.sqlite'));
  }
  let vmiCache;
  for(const path of paths.filter(Boolean))if(await access(path).then(()=>true,()=>false)){vmiCache=path;break;}
  const bridge=spawn(python,['-u',join(root,'tools','ib-gateway.py')],{
    cwd:root,stdio:['ignore','pipe','inherit'],windowsHide:true,
    env:{...ibEnv,VERDANT_IB_TOKEN:secret,VERDANT_IB_WATCH:Object.keys(watch).join(','),IB_VMI_CACHE:vmiCache||''}
  });
  const lines=createInterface({input:bridge.stdout});
  const startup=await new Promise(resolve=>{
    const finish=value=>{clearTimeout(timer);lines.close();resolve(value);};
    const timer=setTimeout(()=>finish(null),5000);
    lines.once('line',line=>finish(/^\d{1,5}$/.test(line)?line:null));
    bridge.once('error',()=>finish(null));bridge.once('exit',()=>finish(null));
  });
  if(!startup){bridge.kill();throw Error('The local IB Gateway bridge failed to start.');}
  return {bridge,bindings:['--binding',`IB_BRIDGE_PORT=${startup}`,'--binding',`IB_BRIDGE_SECRET=${secret}`]};
}

async function serve(ibBindings=[]) {
  const setupKey = randomBytes(32).toString('hex');
  const bindings = ['--binding', 'VERDANT_LOCAL_SETUP=1', '--binding', `VERDANT_MACHINE_KEY=${await machineKey()}`, '--binding', `BOOTSTRAP_KEY=${setupKey}`];
  const child = spawn(process.execPath, [wrangler, 'pages', 'dev', 'dist', '--ip', host, '--port', String(port), ...bindings, ...ibBindings], { cwd: root, stdio: 'inherit', env });
  let stopped = false;
  const closing = done(child).catch(error => ({ error })).finally(() => { stopped = true; });
  let intentional = false;
  const stop = () => { intentional = true; child.kill(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const deadline = Date.now() + 45_000;
    while (!stopped && Date.now() < deadline) {
      const session = await ready();
      if (session && !stopped) {
        console.log(`Verdant is ready at ${url}. Close this window or press Ctrl+C to stop.`);
        await openBrowser(session.setupAllowed ? `${url}/#local-setup=${setupKey}` : url);
        const result = await closing;
        if (!intentional && result.code !== 0) throw result.error || new Error('The local server exited unexpectedly.');
        return;
      }
      await delay(250);
    }
    if (intentional) return;
    if (stopped) throw (await closing).error || new Error('The local server stopped before it was ready.');
    throw new Error('The local server did not become ready. Check the Wrangler output above.');
  } finally {
    if (!stopped) child.kill();
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Node.js 22.12+ and npm are required. Install a current Node.js LTS release.');
  if (args.some(arg => !['--owner-server', '--setup-admin', '--reset-access', '--no-browser'].includes(arg))) throw new Error('Unknown launcher option. Start Trading without arguments to open this PC’s workspace.');
  if (resetAccess && !args.includes('--owner-server')) throw new Error('--reset-access requires explicit --owner-server confirmation. It deletes the local workspace.');
  await requireFreePort();
  await ensureDependencies();
  await npm('run', 'build');
  await npm('run', 'db:local');
  if (resetAccess) {
    const { code } = await done(spawn(process.execPath, [wrangler, 'd1', 'execute', 'trading-local', '--local', '--file', 'tools/reset-access.sql'], { cwd: root, stdio: 'inherit', env }));
    if (code !== 0) throw new Error('Access reset failed. See the database output above.');
    console.log('All local accounts, admin setup and trading records were deleted.');
  }
  const ib=await startIB().catch(error=>{console.warn(`IB data unavailable: ${error.message}`);return null;});
  const stopBridge=()=>ib?.bridge.kill();
  process.once('exit',stopBridge);
  try{await serve(ib?.bindings);}finally{stopBridge();process.removeListener('exit',stopBridge);}
} catch (error) {
  console.error(`Trading startup: ${error.message}`);
  process.exitCode = 1;
}
