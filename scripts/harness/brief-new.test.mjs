import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main, suggestedChecks, suggestedModel } from './brief-new.mjs';

async function run(argv, extra = {}) {
  let out = '';
  let error = '';
  const code = await main({
    argv,
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { error += s; } },
    checks: () => ['pnpm test:example'],
    shared: () => '/work/atlas',
    ...extra,
  });
  return { code, out, err: error };
}

test('--port lets servers run without naming a port, since Playwright picks a free pair at start', async () => {
  const { code, out } = await run(['--slug=feat/x', '--owns=a.mjs', '--port']);
  assert.equal(code, 0);
  assert.match(out, /- Port: Servers may run\. Set no port:/);
  assert.doesNotMatch(out, /PLAYWRIGHT_BASE_URL=/);
  assert.match(out, /Stop every server you start\./);
});

test('--no-server says no server may run', async () => {
  const { code, out } = await run(['--', '--slug=feat/x', '--owns=a.mjs', '--no-server']);
  assert.equal(code, 0);
  assert.match(out, /- Port: No server may run\./);
  assert.match(out, /`pnpm test:example`/);
  assert.match(out, /- Primary sources: the owned files\./);
  assert.match(out, /- Budget: none\./);
});

test('a brief carries the six handoff headings in order, the receiver restating last', async () => {
  const { code, out } = await run(['--slug=feat/x', '--owns=a.mjs']);
  assert.equal(code, 0);
  const headings = [...out.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  assert.deepEqual(headings, ['Intent', 'Done', 'Facts', 'Uncertainty', 'If-then', 'Restatement']);
  assert.match(out, /## Restatement\n\n\(Receiver: /);
});

test('a writer gets its own worktree, never the shared checkout, and checks its branch before each commit', async () => {
  const brief = await run(['--slug=feat/x', '--owns=a.mjs']);
  assert.equal(brief.code, 0);
  assert.match(brief.out, /- Worktree: `\/work\/atlas-feat-x`, your own; never the shared checkout `\/work\/atlas`\./);
  assert.match(brief.out, /- Branch: `feat\/x`\. Before every commit run `git -C \/work\/atlas-feat-x branch --show-current`; if it does not print `feat\/x`, do not commit/);
  const named = await run(['--slug=feat/x', '--branch=fix/y', '--worktree=/elsewhere/y', '--owns=a.mjs']);
  assert.match(named.out, /- Worktree: `\/elsewhere\/y`/);
  assert.match(named.out, /commit on branch `fix\/y`/);
  const shared = await run(['--slug=feat/x', '--worktree=/work/atlas/', '--owns=a.mjs']);
  assert.equal(shared.code, 1);
  assert.match(shared.err, /is the shared checkout/);
  const unknown = await run(['--slug=feat/x', '--owns=a.mjs'], { shared: () => '' });
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /pass --worktree=<path>/);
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
  for (const repoWide of [/^pnpm knip\b/, /^pnpm build\b/, /^pnpm test:mcp:/, /playwright test/]) {
    assert.ok(!checks.some((command) => repoWide.test(command)), `${repoWide} must not be a slice's must-stay-green line`);
  }
});

test('the lead is told a cheaper model only for screen code that is no security surface', async () => {
  const cheaper = (owns) => suggestedModel(owns).startsWith('model: sonnet, effort: high');
  assert.ok(cheaper(['src/widgets/work-run/', 'messages/en/workRun.json', 'docs/specs/2026-11-20-long-work-in-background.md']));
  assert.ok(!cheaper(['src/widgets/work-run/', 'src-tauri/crates/agent-undo/src/']), 'one Rust folder is enough');
  assert.ok(!cheaper(['scripts/harness/brief-new.mjs']));
  assert.match(suggestedModel(['src/features/acp-session/']), /effort: high; src\/features\/acp-session\/model\/\S+ is a security surface/);
  const brief = await run(['--slug=fix/x', '--owns=src/widgets/work-run/']);
  assert.match(brief.err, /^\[brief-new\] Call it on: model: sonnet, effort: high/);
  assert.doesNotMatch(brief.out, /sonnet/, 'the brief itself says nothing about the model');
});
