import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchMainWithToken } from '../tools/github-setup.mjs';

const remote = 'https://github.com/Palakkaalakak/TradingProject.git';
const fakeToken = 'github_pat_' + 'x'.repeat(30);

function fixture({ url = remote, apiStatus = 200, gitStatus = 0 } = {}) {
  const calls = [];
  const options = {
    request: async (...args) => { calls.push(['api', ...args]); return { status: apiStatus }; },
    git: (command, args, config) => {
      calls.push([command, args, config]);
      return args[0] === 'remote' ? { status: 0, stdout: `${url}\n` } : { status: gitStatus };
    },
  };
  return { options, calls };
}

test('GitHub setup validates the token and fetches only main without persisting credentials', async () => {
  const { options, calls } = fixture();
  await fetchMainWithToken(fakeToken, options);
  const [, endpoint, request] = calls[1];
  assert.equal(endpoint, 'https://api.github.com/repos/Palakkaalakak/TradingProject/branches/main');
  assert.equal(request.headers.Authorization, `Bearer ${fakeToken}`);
  assert.equal(request.redirect, 'error');
  const [git, args, config] = calls[2];
  assert.equal(git, 'git');
  assert.deepEqual(args.slice(-3), ['fetch', remote, 'refs/heads/main']);
  assert.ok(args.includes(`http.${remote}.extraHeader=VERDANT_GITHUB_AUTH_HEADER`));
  assert.ok(args.includes('credential.helper='));
  assert.ok(args.includes('http.followRedirects=false'));
  const encoded = Buffer.from(`x-access-token:${fakeToken}`).toString('base64');
  assert.ok(args.every(arg => !arg.includes(fakeToken) && !arg.includes(encoded)));
  assert.equal(config.env.VERDANT_GITHUB_AUTH_HEADER, `Authorization: Basic ${encoded}`);
  assert.equal(config.stdio, 'ignore');
});

test('GitHub setup stops before fetching when origin or the token is wrong', async () => {
  const wrongOrigin = fixture({ url: 'https://example.test/repo.git' });
  await assert.rejects(fetchMainWithToken(fakeToken, wrongOrigin.options), /expects an HTTPS checkout/);
  assert.equal(wrongOrigin.calls.length, 1);
  for (const apiStatus of [401, 403, 404]) {
    const { options, calls } = fixture({ apiStatus });
    await assert.rejects(fetchMainWithToken(fakeToken, options), /rejected the token|did not confirm access/);
    assert.equal(calls.length, 2);
  }
  const { options, calls } = fixture();
  await assert.rejects(fetchMainWithToken('not a token', options), /personal access token/);
  assert.equal(calls.length, 0);
});

test('a failed authenticated fetch reports failure without retrying anonymously', async () => {
  const { options, calls } = fixture({ gitStatus: 128 });
  await assert.rejects(fetchMainWithToken(fakeToken, options), /No update was applied/);
  assert.equal(calls.length, 3);
});
