import assert from 'node:assert/strict';
import { test } from 'node:test';

import { freePort, main, suggestedChecks } from './brief-new.mjs';

async function run(argv, extra = {}) {
  let out = '';
  let error = '';
  const code = await main({
    argv,
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { error += s; } },
    checks: () => ['pnpm test:example'],
    ...extra,
  });
  return { code, out, err: error };
}

test('port selection skips a port with a listener and a port it cannot bind', async () => {
  const held = new Set([3200, 3201]);
  const unbindable = new Set([3202]);
  const asked = [];
  const ports = {
    hasListener: async (port) => { asked.push(port); return held.has(port); },
    canListen: async (port) => !unbindable.has(port),
  };
  assert.equal(await freePort({ from: 3200, to: 3299, ...ports }), 3203);
  assert.deepEqual(asked, [3200, 3201, 3202, 3203], 'the scan stops at the first usable port');
  const { out } = await run(['--slug=feat/x', '--owns=a.mjs', '--port'], { findPort: () => freePort(ports) });
  assert.match(out, /1\. Port: Use port 3203 only: set `PLAYWRIGHT_BASE_URL=http:\/\/localhost:3203`/);
  assert.match(out, /add `PLAYWRIGHT_STATIC=1` when proof must cover the exported build/);
  assert.match(out, /pass the same environment to `pnpm checks:changed`\. Run one spec at a time\./);
});

test('port selection returns null when every port in the band is taken', async () => {
  assert.equal(await freePort({ from: 3200, to: 3203, hasListener: async () => true, canListen: async () => true }), null);
  assert.equal(await freePort({ from: 3200, to: 3203, hasListener: async () => false, canListen: async () => false }), null);
});

test('--no-server says no server may run', async () => {
  const { code, out } = await run(['--', '--slug=feat/x', '--owns=a.mjs', '--no-server']);
  assert.equal(code, 0);
  assert.match(out, /1\. Port: No server may run\./);
  assert.match(out, /`pnpm test:example`/);
  assert.match(out, /6\. Primary sources: the owned files\./);
  assert.match(out, /8\. Budget: none\./);
  assert.match(out, /## Task\n/);
});

test('a slice commits for the integration branch, pushes nothing and runs only its own checks', async () => {
  const brief = await run(['--slug=feat/x', '--owns=a.mjs']);
  assert.equal(brief.code, 0);
  assert.match(brief.out, /do not push and open no pull request/);
  assert.match(brief.out, /merges it into the integration branch with `--no-ff` as soon as it returns; never squash, rebase or cherry-pick/);
  assert.match(brief.out, /`pnpm checks:changed -- --run --slice`/);
  assert.doesNotMatch(brief.out, /gh pr create/);
  assert.equal((await run(['--slug=feat/x', '--owns=a.mjs', '--path=integration'])).code, 0);
  const train = await run(['--slug=feat/x', '--owns=a.mjs', '--path=train']);
  assert.equal(train.code, 1);
  assert.match(train.err, /--path=train is retired/);
});

test('a brief lists only slice checks: the repo-wide lanes wait for the integration tree', () => {
  const checks = suggestedChecks(['src/shared/lib/cn.ts', 'scripts/harness/brief-new.mjs']);
  assert.ok(checks.some((command) => command.startsWith('pnpm exec eslint')), 'the planner ran and printed slice checks');
  for (const repoWide of [/^pnpm knip\b/, /^pnpm typecheck\b/, /^pnpm test:contracts\b/, /^pnpm build\b/, /^pnpm test:mcp:/]) {
    assert.ok(!checks.some((command) => repoWide.test(command)), `${repoWide} must not be a slice's must-stay-green line`);
  }
});
