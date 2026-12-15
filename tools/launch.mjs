import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

async function serve() {
  const [{Miniflare,convertV4MiniflareOptions},{unstable_readConfig},{serveIB}]=await Promise.all([
    import('miniflare'),import('wrangler'),import('./ib-launcher.mjs')
  ]);
  const config=unstable_readConfig({config:join(root,'wrangler.jsonc')});
  const setupKey=randomBytes(32).toString('hex');
  const bindings={VERDANT_LOCAL_SETUP:'1',VERDANT_MACHINE_KEY:await machineKey(),BOOTSTRAP_KEY:setupKey};
  const d1Databases=Object.fromEntries(config.d1_databases.map(db=>[db.binding,db.preview_database_id||db.database_id]));
  const ib=await serveIB(root,env);
  let runtime,stop;
  const shutdown=new Promise(resolve=>{stop=resolve;});
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  try{
    runtime=new Miniflare(convertV4MiniflareOptions({
      host,port,name:config.name,compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
      modules:true,scriptPath:join(root,'dist','_worker.js'),bindings,d1Databases,
      // Same database as `wrangler d1 migrations apply --local`.
      resourcePersistencePath:join(root,'.wrangler','state','v3'),
      assets:{directory:join(root,'public'),binding:'ASSETS',routerConfig:{has_user_worker:true},run_worker_first:true},
      serviceBindings:{IB:ib.handle}
    }));
    await runtime.ready;
    const response=await runtime.dispatchFetch(`${url}/api/session`);
    if(!response.ok)throw Error('The local workspace database could not be opened. Check the Trading window.');
    const session=await response.json();
    if(!session.localhost)throw Error('The local workspace did not start on loopback.');
    console.log(`Verdant is ready at ${url}. IB connects in the background. Close this window or press Ctrl+C to stop.`);
    await openBrowser(session.setupAllowed ? `${url}/#local-setup=${setupKey}` : url);
    await shutdown;
  }finally{
    process.removeListener('SIGINT',stop);
    process.removeListener('SIGTERM',stop);
    ib.close();
    await runtime?.dispose();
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
  await serve();
} catch (error) {
  console.error(`Trading startup: ${error.message}`);
  process.exitCode = 1;
}
