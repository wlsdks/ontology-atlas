import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main, suggestedChecks } from './brief-new.mjs';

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

test('--port lets servers run without naming a port, since Playwright picks a free pair at start', async () => {
  const { code, out } = await run(['--slug=feat/x', '--owns=a.mjs', '--port']);
  assert.equal(code, 0);
  assert.match(out, /1\. Port: Servers may run\. Set no port:/);
  assert.doesNotMatch(out, /PLAYWRIGHT_BASE_URL=/);
  assert.match(out, /Stop every server you start\./);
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
  assert.match(brief.out, /run `pnpm checks:changed -- --run --slice` once\. After a small fix, rerun only what failed\. Once the lead has merged the slice, do not run slice checks again\./);
  assert.doesNotMatch(brief.out, /gh pr create/);
  assert.equal((await run(['--slug=feat/x', '--owns=a.mjs', '--path=integration'])).code, 0);
  const train = await run(['--slug=feat/x', '--owns=a.mjs', '--path=train']);
  assert.equal(train.code, 1);
  assert.match(train.err, /--path=train is retired/);
});

test('a brief lists only slice checks: the repo-wide lanes wait for the integration tree', () => {
  const checks = suggestedChecks(['src/shared/lib/cn.ts', 'scripts/harness/brief-new.mjs']);
  assert.ok(checks.some((command) => command.startsWith('pnpm exec eslint')), 'the planner ran and printed slice checks');
  for (const repoWide of [/^pnpm knip\b/, /^pnpm test:contracts\b/, /^pnpm build\b/, /^pnpm test:mcp:/, /playwright test/]) {
    assert.ok(!checks.some((command) => repoWide.test(command)), `${repoWide} must not be a slice's must-stay-green line`);
  }
});
