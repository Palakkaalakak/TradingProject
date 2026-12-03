import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const repo = 'Palakkaalakak/TradingProject';
const remote = `https://github.com/${repo}.git`;
const root = fileURLToPath(new URL('../', import.meta.url));
const headerEnv = 'VERDANT_GITHUB_AUTH_HEADER';

export async function fetchMainWithToken(token, { request = fetch, git = spawnSync } = {}) {
  if (!/^(?:github_pat_|ghp_)[A-Za-z0-9_]{10,250}$/.test(token ?? '')) {
    throw new Error('Enter a GitHub personal access token (github_pat_ or ghp_).');
  }
  const origin = git('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' });
  if (origin.status !== 0 || origin.stdout.trim() !== remote) {
    throw new Error(`This setup expects an HTTPS checkout with origin set to ${remote}`);
  }
  let status;
  try {
    ({ status } = await request(`https://api.github.com/repos/${repo}/branches/main`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }));
  } catch {
    throw new Error('Could not reach the GitHub API. Check your network and try again.');
  }
  if (status === 401) throw new Error('GitHub rejected the token. Check that it is valid and has not expired.');
  if (status !== 200) throw new Error(`GitHub did not confirm access to main (HTTP ${status}). Check repository access and read permissions.`);

  // Supply the header only to this child process, not as a Git argument or saved credential.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(GIT_TRACE|GIT_CURL_VERBOSE|GIT_SSL_NO_VERIFY|GIT_ASKPASS|SSH_ASKPASS)/i.test(key)));
  const result = git('git', [
    '--config-env', `http.${remote}.extraHeader=${headerEnv}`,
    '-c', 'credential.helper=', '-c', 'core.askPass=', '-c', 'http.followRedirects=false',
    'fetch', remote, 'refs/heads/main',
  ], {
    cwd: root, stdio: 'ignore', timeout: 120_000, windowsHide: true,
    env: { ...env, GIT_TERMINAL_PROMPT: '0', [headerEnv]: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` },
  });
  if (result.status !== 0) throw new Error('Authenticated fetch failed. Check Git for Windows, network access and token permissions. No update was applied.');
}

async function promptToken() {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Run setup in an interactive terminal; do not pipe or pass your token on the command line.');
  const silent = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const input = createInterface({ input: stdin, output: silent, terminal: true, historySize: 0 });
  stdout.write('GitHub personal access token (input hidden, Ctrl+C to cancel): ');
  try {
    return await new Promise(resolve => {
      input.once('close', () => resolve(null));
      input.once('SIGINT', () => input.close());
      input.question('', resolve);
    });
  } finally {
    input.close();
    stdout.write('\n');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error('Do not pass tokens on the command line. Use the hidden prompt.');
    const token = await promptToken();
    if (token === null) throw new Error('GitHub setup cancelled.');
    await fetchMainWithToken(token.trim());
    console.log('Fetched main from GitHub. The token was not saved.');
  } catch (error) {
    console.error(`GitHub setup: ${error.message}`);
    process.exitCode = 1;
  }
}
