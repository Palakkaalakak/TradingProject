import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';
const port = 3000;
const url = `http://${host}:${port}`;
const args = process.argv.slice(2);
const resetAccess = args.includes('--reset-access');
const suppliedURL = args.find(arg => arg.startsWith('--workspace-url='))?.slice('--workspace-url='.length);
const shared = process.env.VERDANT_WORKSPACE_URL;
const ownerServer = args.includes('--owner-server');
const setupAdmin = args.includes('--setup-admin');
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
    const res = await fetch(`${url}/api/ready`, { signal: AbortSignal.timeout(900) });
    if (!res.ok) return false;
    const body = await res.json();
    return body.ok === true && body.mode === 'paper';
  } catch { return false; }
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
  const setupKey = setupAdmin ? randomBytes(32).toString('hex') : null;
  const bindings = ['--binding', 'VERDANT_LOCAL_SETUP=1', '--binding', `VERDANT_MACHINE_KEY=${await machineKey()}`];
  if (setupKey) bindings.push('--binding', `BOOTSTRAP_KEY=${setupKey}`);
  const child = spawn(process.execPath, [wrangler, 'pages', 'dev', 'dist', '--ip', host, '--port', String(port), ...bindings], { cwd: root, stdio: 'inherit', env });
  let stopped = false;
  const closing = done(child).catch(error => ({ error })).finally(() => { stopped = true; });
  let intentional = false;
  const stop = () => { intentional = true; child.kill(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const deadline = Date.now() + 45_000;
    while (!stopped && Date.now() < deadline) {
      if (await ready() && !stopped) {
        console.log(`Verdant is ready at ${url}. Close this window or press Ctrl+C to stop.`);
        if (setupKey) console.log(`Owner installation key (do not share): ${setupKey}\nAfter setup or recovery, restart with --owner-server only.`);
        await openBrowser(url);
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

function sharedTarget(value) {
  let target;
  try { target = new URL(value.trim()); } catch { throw new Error('Enter a valid HTTPS workspace link.'); }
  if (target.protocol !== 'https:' || target.username || target.password) throw new Error('Use an HTTPS workspace link without a username or password in it.');
  return target.href;
}

async function showWorkspaceEntry() {
  const css = await readFile(join(root, 'public', 'style.css'), 'utf8');
  let origin;
  const page = (res, error = '') => {
    res.writeHead(error ? 400 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open Verdant</title><style>${css}</style></head>
      <body><main class="gate"><section class="panel gate-card" aria-labelledby="title">
      <div class="brand gate-brand"><span><b>verdant<span>.</span></b><small>TRADING WORKSPACE</small></span></div>
      <h1 id="title">Open your trading workspace</h1>
      <p>Open the same workspace link on any device to sign in with your existing account and see your trades.</p>
      ${error ? `<p role="alert">${error}</p>` : ''}
      <form method="post" action="/"><label>Shared workspace link<input type="url" name="url" placeholder="https://…" maxlength="2048" required></label>
      <button class="btn primary" type="submit">Open shared workspace</button></form>
      <p class="gate-note">This screen does not create a new account or database on this device.</p>
      </section></main></body></html>`);
  };
  const server = createHttpServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
    if (req.headers.host !== new URL(origin).host || (req.method === 'POST' && req.headers.origin !== origin)) { res.writeHead(403).end(); return; }
    if (req.url !== '/') { res.writeHead(404).end(); return; }
    if (req.method === 'GET') { page(res); return; }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 8192) { res.writeHead(413).end(); return; }
      }
      const target = sharedTarget(new URLSearchParams(body).get('url') ?? '');
      res.writeHead(303, { Location: target });
      res.end();
      server.close();
    } catch {
      if (!res.destroyed) page(res, 'Enter a valid HTTPS workspace link without a username or password in it.');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => { origin = `http://${host}:${server.address().port}`; resolve(); });
  });
  console.log(`Open Verdant startup at ${origin}`);
  await openBrowser(origin);
}

try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Node.js 22.12+ and npm are required. Install a current Node.js LTS release.');
  if (args.some(arg => !['--owner-server', '--setup-admin', '--reset-access', '--no-browser'].includes(arg) && !arg.startsWith('--workspace-url='))) throw new Error('Unknown launcher option.');
  if (resetAccess && !ownerServer) throw new Error('--reset-access requires --owner-server on the PC that holds the workspace database.');
  if (setupAdmin && !ownerServer) throw new Error('--setup-admin requires --owner-server on the designated workspace server.');
  if (ownerServer && suppliedURL !== undefined) throw new Error('Choose either the local owner server or a shared workspace URL.');
  if (ownerServer) {
    await requireFreePort();
    await ensureDependencies();
    await npm('run', 'build');
    await npm('run', 'db:local');
    if (resetAccess) {
      const { code } = await done(spawn(process.execPath, [wrangler, 'd1', 'execute', 'trading-local', '--local', '--file', 'tools/reset-access.sql'], { cwd: root, stdio: 'inherit', env }));
      if (code !== 0) throw new Error('Access reset failed. See the database output above.');
      console.log('All local accounts, admin setup and trading records were deleted. To initialize or restore the workspace, start with --owner-server --setup-admin.');
    }
    await serve();
  } else {
    const release = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    const value = suppliedURL ?? (shared?.trim() || release.verdantWorkspaceURL);
    let target;
    if (suppliedURL !== undefined) target = sharedTarget(suppliedURL);
    else if (value) {
      try { target = sharedTarget(value); } catch { /* Correct invalid saved configuration in the browser. */ }
    }
    if (target) {
      console.log(`Open the shared Verdant workspace at ${target}`);
      await openBrowser(target);
    } else await showWorkspaceEntry();
  }
} catch (error) {
  console.error(`Trading startup: ${error.message}`);
  process.exitCode = 1;
}
