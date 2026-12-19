import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatByPr, loadTrees, mergedRange, reportByPr } from './harness-token-prs.mjs';

const DAY = '2026-12-19';
const at = (clock) => `${DAY}T${clock}:00.000Z`;
let ids = 0;
// One assistant response of `tokens` cache-read tokens (input 0, output 0) and optional tool calls.
const reply = (clock, tokens, tools = [], text = '') => JSON.stringify({
  type: 'assistant', timestamp: at(clock),
  message: {
    id: `m${(ids += 1)}`,
    usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: tokens },
    content: [...(text ? [{ type: 'text', text }] : []), ...tools.map(([name, input, id]) => ({ type: 'tool_use', id: id ?? `t${(ids += 1)}`, name, input }))],
  },
});
const prompt = (text) => JSON.stringify({ type: 'user', message: { content: text } });
const result = (id, text) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const bash = (command, id) => ['Bash', { command }, id];

const PRS = [
  { number: 101, title: 'one', headRefName: 'feat/one', createdAt: at('10:30'), mergedAt: at('12:30') },
  { number: 102, title: 'two', headRefName: 'feat/two', createdAt: at('12:00'), mergedAt: at('14:00') },
  { number: 103, title: 'three', headRefName: 'fix/three', createdAt: at('11:00'), mergedAt: at('16:00') },
  { number: 104, title: 'four', headRefName: 'docs/four', createdAt: at('09:00'), mergedAt: at('09:30') },
  { number: 105, title: 'train', headRefName: 'train/20261219-101', createdAt: at('12:10'), mergedAt: at('12:30') },
];

let root;
let report;
before(async () => {
  root = mkdtempSync(join(tmpdir(), 'atlas-tokens-prs-'));
  const put = (path, lines) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), lines.join('\n'));
  };
  // Lead A creates #101 (gh pr create, its result names the URL) and lands #102 (pr:land only).
  put('-repo/aaaa1111-lead.jsonl', [
    prompt('Build one and two'),
    reply('10:00', 1_000, [bash('gh pr create --draft --head feat/one', 'create-101')]),
    result('create-101', 'https://github.com/o/r/pull/101'),
    reply('11:00', 2_000, [bash('git diff docs/four')]),
    reply('11:50', 3_000, [['SendMessage', { to: 'aimpl', message: 'Fix the reviewer finding in feat/one' }]]),
    reply('11:55', 0, [['SendMessage', { to: 'arev', message: 'Thanks' }]]),
    reply('13:00', 4_000, [bash('pnpm pr:land 102')]),
    reply('15:00', 8_000),
  ]);
  put('-repo/aaaa1111-lead/subagents/agent-aimpl.jsonl', [
    prompt('Implement on feat/one'),
    reply('10:05', 100, [bash('git commit -m one'), bash('git push -u origin feat/one')]),
    reply('11:52', 200),
    reply('13:00', 400),
  ]);
  put('-repo/aaaa1111-lead/subagents/agent-aimpl.meta.json', [JSON.stringify({ agentType: 'implementer', description: 'Build one' })]);
  put('-repo/aaaa1111-lead/subagents/agent-arev.jsonl', [
    prompt('Review the head of feat/one'),
    reply('11:40', 1_600, [['SubagentHandback', { message: '## Verdict: fix\n\nOne finding.' }]]),
  ]);
  put('-repo/aaaa1111-lead/subagents/agent-arev.meta.json', [JSON.stringify({ agentType: 'code-reviewer', description: 'Review one' })]);
  // An agent with no branch evidence follows the lead's time window.
  put('-repo/aaaa1111-lead/subagents/agent-aplan.jsonl', [prompt('Plan the second change'), reply('11:30', 3_200)]);
  put('-repo/aaaa1111-lead/subagents/agent-aplan.meta.json', [JSON.stringify({ agentType: 'product-planner', description: 'Plan two' })]);
  // Lead B only pushes the head branch of #103; its teammate reviewer reports by message.
  put('-repo/bbbb2222-lead.jsonl', [
    prompt('Fix three'),
    reply('10:40', 10_000, [bash('git push -u origin fix/three')]),
  ]);
  put('-repo/cccc3333-mate.jsonl', [
    JSON.stringify({ type: 'agent-setting', agentSetting: 'code-reviewer' }),
    JSON.stringify({ type: 'user', teamName: 'session-bbbb2222', agentName: 'reviewer', message: { content: 'Review fix/three' } }),
    reply('10:50', 20_000, [['SendMessage', { to: 'lead', message: 'VERDICT reviewer pass round=1 file=review.md' }]]),
  ]);
  report = reportByPr({ trees: await loadTrees({ projectsDir: root, match: 'repo', ...mergedRange(DAY) }), prs: PRS, ...mergedRange(DAY), merged: DAY });
});
after(() => rmSync(root, { recursive: true, force: true }));

const pr = (number) => report.pullRequests.find((row) => row.number === number);

test('attributes a PR to the session that created it, else landed it, else pushed its head branch', () => {
  assert.deepEqual(report.pullRequests.map((row) => [row.number, row.session.slice(0, 8), row.attribution]), [
    [101, 'aaaa1111', 'created'], [102, 'aaaa1111', 'landed'], [103, 'bbbb2222', 'branch'],
  ]);
  assert.equal(report.trains, 1);
});

test('lists a PR with no create, land or branch write as unattributed, even when a transcript reads its branch', () => {
  assert.deepEqual(report.unattributed.map((row) => row.number), [104]);
  assert.ok(formatByPr(report).some((line) => line.includes('#104 docs/four')));
});

test('splits one lead across its PRs by creation-time windows and marks the split approximate', () => {
  assert.deepEqual([pr(101).lead.tokens, pr(102).lead.tokens], [1_000, 5_000]);
  assert.deepEqual([pr(101).leadApproximate, pr(103).leadApproximate], [true, false]);
  const lead = report.sessions.find((row) => row.session.startsWith('aaaa1111'));
  assert.deepEqual([lead['landing-tail'].lead.tokens, lead['after-last-landing'].lead.tokens], [4_000, 8_000]);
});

test('gives an agent to the PR whose branch it worked on until that PR merged, else to the lead window', () => {
  assert.deepEqual(pr(101).agentsUsed.map((agent) => [agent.type, agent.assigned, agent.tokens]).sort(), [
    ['code-reviewer', 'branch', 1_600], ['implementer', 'branch', 300],
  ]);
  assert.deepEqual(pr(102).agentsUsed.map((agent) => [agent.type, agent.assigned, agent.tokens]), [['product-planner', 'time', 3_200]]);
  assert.equal(report.sessions.find((row) => row.session.startsWith('aaaa1111'))['not-on-a-landed-pr'].agents.tokens, 400);
});

test('counts a teammate\'s tokens on its lead\'s PR and calls that formation agent-teams', () => {
  assert.deepEqual([pr(103).teammates.tokens, pr(103).agents.tokens, pr(103).lead.tokens], [20_000, 20_000, 10_000]);
  assert.equal(pr(103).formation, 'agent-teams');
  assert.deepEqual([pr(103).review.verdicts, pr(103).review.rounds], [['code-reviewer: pass'], 1]);
});

test('reads formation, review sends, verdicts and the sends back to the implementer after a review', () => {
  assert.deepEqual([pr(101).formation, pr(102).formation], ['implementer + reviewer', 'lead + advisers']);
  assert.deepEqual(pr(102).leadSends, { all: 2, baselineRegex: 1 });
  // The lead's 11:50 send to the implementer counts for #101 though it falls in #102's time window;
  // its 11:55 send went to the reviewer, not back to the implementer.
  assert.deepEqual(pr(101).review, { reviewers: 1, verdicts: ['code-reviewer: fix'], rounds: null, fixSends: 1 });
});

test('prints the same report as JSON from saved PRs without gh', () => {
  const prs = join(root, 'prs.json');
  writeFileSync(prs, JSON.stringify(PRS));
  const script = fileURLToPath(new URL('./harness-token-report.mjs', import.meta.url));
  const out = JSON.parse(execFileSync('node', [script, '--by-pr', `--merged=${DAY}`, `--prs=${prs}`, `--projects=${root}`, '--match=repo', '--json'], { encoding: 'utf8' }));
  assert.deepEqual(out.pullRequests.map((row) => row.number), [101, 102, 103]);
  assert.equal(out.unattributed[0].number, 104);
});
