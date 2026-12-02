import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';
const port = 3000;
const url = `http://${host}:${port}`;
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

async function openBrowser() {
  if (process.argv.includes('--no-browser')) return;
  const [program, args] = windows ? ['cmd.exe', ['/d', '/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const { code } = await done(spawn(program, args, { cwd: root, stdio: 'ignore', windowsHide: true }));
    if (code !== 0) throw new Error('Browser opener returned an error.');
  } catch {
    console.log(`Could not open the default browser automatically. Visit ${url}`);
  }
}

async function serve() {
  const child = spawn(process.execPath, [wrangler, 'pages', 'dev', 'dist', '--ip', host, '--port', String(port), '--binding', 'VERDANT_LOCAL_SETUP=1'], { cwd: root, stdio: 'inherit', env });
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
        await openBrowser();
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
  await requireFreePort();
  await ensureDependencies();
  await npm('run', 'build');
  await npm('run', 'db:local');
  await serve();
} catch (error) {
  console.error(`Trading startup: ${error.message}`);
  process.exitCode = 1;
}
