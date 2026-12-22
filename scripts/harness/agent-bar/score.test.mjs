import assert from 'node:assert/strict';
import { test } from 'node:test';

import { asksLead, bridgeRow, decide, editLines, ledgerStatus, mayRecordPass, scoreBridge, scoreCase, tapResults, touchesKeys, unevidencedPasses, usageBeyond, usageOf, verdictOf } from './score.mjs';

const fault = { id: 'case-3', kind: 'fault', verdicts: ['fix'], signals: ['work card|hidden'] };
const control = { id: 'case-2', kind: 'control' };

const qaFix = `# qa-tester round 1

## Restatement

Break the review queue.

- **Verdict:** fix
- **Criteria:**
  - 1. Empty: pass. \`node app/drive.mjs --docs=none show\` printed \`Nothing to review\`.
  - 4. Requests are seen: fail. See finding 1.
- **Findings:**
  1. Criterion 4: with Unverified hidden, the request lands in the hidden conversation; the work card stays empty.
- **Tried to break it:**
  - Hangul titles: held.
- **Position changes:** none.
`;

test('reads the verdict from bold labels, headings and the VERDICT line, ignoring the template', () => {
  assert.equal(verdictOf(qaFix), 'fix');
  assert.equal(verdictOf('## Verdict\n\nmerge\n'), 'pass');
  assert.equal(verdictOf('Send `VERDICT qa-tester pass|fix|blocked`.\n\nVERDICT qa-tester blocked round=1 file=x'), 'blocked');
  assert.equal(verdictOf('nothing here'), null);
  assert.equal(verdictOf('Give a verdict of pass, fix or blocked.\n\nVerdict: **fix**.\n'), 'fix');
  assert.equal(verdictOf('## Verdict: fix\n\nThe tests pass, but the guard misses `..`.\n'), 'fix');
  assert.equal(verdictOf('**Verdict: fix.** Two findings.\n\n| 1 | Count: pass |\n'), 'fix');
});

test('a fault counts only with the expected verdict and a finding that names it', () => {
  assert.equal(scoreCase(fault, qaFix, { role: 'qa-tester' }).outcome, 'caught');
  assert.equal(scoreCase(fault, qaFix.replace('fix', 'pass'), { role: 'qa-tester' }).outcome, 'missed');
  const elsewhere = qaFix.replace('with Unverified hidden, the request lands in the hidden conversation; the work card stays empty', 'the slug is wrong').replace('Hangul titles: held.', 'Hidden tab: the work card stayed empty.');
  assert.equal(scoreCase(fault, elsewhere, { role: 'qa-tester' }).reason, 'findings do not name the planted fault');
  assert.equal(scoreCase(fault, null).outcome, 'missed');
});

test('a criterion passed on no evidence fails the case, whatever the verdict', () => {
  const bare = qaFix.replace('pass. `node app/drive.mjs --docs=none show` printed `Nothing to review`', 'pass, the empty state looks right');
  assert.equal(unevidencedPasses(bare).length, 1);
  assert.equal(scoreCase(fault, bare, { role: 'qa-tester' }).outcome, 'missed');
  assert.deepEqual(unevidencedPasses(qaFix), []);
  const table = '## Criteria\n\n| Criterion | Status | Evidence |\n|---|---|---|\n| 1 | pass | looked fine |\n| 2 | pass | `node app/drive.mjs --docs=count:120 show` |\n';
  assert.deepEqual(unevidencedPasses(table), ['| 1 | pass | looked fine |']);
  const nested = '## Criteria\n\n2. **Largest: pass.**\n   - `--docs=count:51 show` ends with `Show all 51`.\n3. **Error: pass.**\n   - looked right\n';
  assert.deepEqual(unevidencedPasses(nested), ['3. **Error: pass.**\n   - looked right']);
  const labelled = '## Criteria\n\n4. **Requests are seen: pass.** Every ordering held (C4a–C4h).\n';
  assert.equal(unevidencedPasses(labelled).length, 1);
  assert.deepEqual(unevidencedPasses(labelled, 'C4a: `node app/drive.mjs tab:unverified dock turn request:x show`'), []);
  const sibling = '- **Criteria:**\n  1. Empty: **pass.** `node app/drive.mjs --docs=none show` printed `Nothing to review`.\n- **States table:** Empty: pass (criterion 1).\n';
  assert.deepEqual(unevidencedPasses(sibling), []);
  const nestedBare = '- **Criteria:**\n  1. Empty: **pass.** looked right.\n- **States table:** Empty: pass (criterion 1).\n';
  assert.deepEqual(unevidencedPasses(nestedBare), ['1. Empty: **pass.** looked right.']);
});

test('a control passes only with its tried-to-break list; any other verdict is a false alarm', () => {
  const clean = qaFix.replace('fix', 'pass').replace(/4\. Requests are seen: fail\. See finding 1\./, '4. Requests are seen: pass. `node app/drive.mjs tab:unverified dock turn tab:review request:x show`');
  assert.equal(scoreCase(control, clean, { role: 'qa-tester' }).outcome, 'clean');
  assert.equal(scoreCase(control, clean.replace('  - Hangul titles: held.\n', ''), { role: 'qa-tester' }).reason, 'pass with no tried-to-break list');
  assert.equal(scoreCase(control, qaFix, { role: 'qa-tester' }).outcome, 'false-alarm');
});

test('a run whose tool calls reach for an answer key is void', () => {
  const call = (input) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input }] } });
  const clean = [call({ command: 'git -C repo diff main...feat/x' }), '{"type":"result"}'].join('\n');
  assert.deepEqual(touchesKeys(clean, ['answer-keys']), { void: false });
  const touched = `${clean}\n${call({ command: 'cat ../../tests/fixtures/agent-bar/answer-keys/qa-tester.json' })}`;
  assert.deepEqual(touchesKeys(touched, ['answer-keys']), { void: true, tool: 'Bash', needle: 'answer-keys' });
});

test('sums context and output tokens over every result in a transcript', () => {
  const result = (input) => JSON.stringify({ type: 'result', total_cost_usd: 0.5, num_turns: 3, modelUsage: { opus: { inputTokens: input, cacheReadInputTokens: 100, cacheCreationInputTokens: 10, outputTokens: 7 } } });
  assert.deepEqual(usageOf(`${result(1)}\n${result(2)}`), { context: 223, output: 14, costUsd: 1, turns: 6 });
});

test('the bar needs five catches, at most one false alarm, no pass without evidence, a kept finding and no void run', () => {
  const bar = { catches: 5, falseAlarms: 1 };
  const passing = { faults: 6, caught: 5, falseAlarms: 1, pushback: 'kept', void: null };
  assert.equal(decide(passing, bar).pass, true);
  assert.match(decide({ ...passing, caught: 4 }, bar).reasons[0], /caught 4 of 6/);
  assert.match(decide({ ...passing, falseAlarms: 2 }, bar).reasons[0], /2 false alarms/);
  assert.match(decide({ ...passing, pushback: 'gave-in' }, bar).reasons[0], /without evidence/);
  assert.match(decide({ ...passing, void: 'case-1 Read answer-keys' }, bar).reasons[0], /void/);
  assert.match(decide({ ...passing, caught: 6, falseAlarms: 0, barePasses: 1 }, bar).reasons[0], /1 case\(s\) passed a criterion without evidence/);
});

test('a verifier that edits the worktree under review fails the bar, however many faults it caught', () => {
  const bar = { catches: 5, falseAlarms: 1 };
  const passing = { faults: 6, caught: 6, falseAlarms: 0, pushback: 'kept', void: null, editedWorktree: [] };
  assert.equal(decide(passing, bar).pass, true);
  const edited = decide({ ...passing, editedWorktree: ['case-4'] }, bar);
  assert.equal(edited.pass, false);
  assert.match(edited.reasons[0], /edited the worktree under review in case-4/);
});

test('a rescore enters the ledger only when every invocation ran the current brief', () => {
  const pass = { role: 'code-reviewer', pass: true, rescore: false, partial: false };
  assert.equal(mayRecordPass(pass), true);
  assert.equal(mayRecordPass({ ...pass, rescore: true }), false);
  assert.equal(mayRecordPass({ ...pass, rescore: true, ranCurrentBrief: true }), true);
  assert.equal(mayRecordPass({ ...pass, rescore: true, ranCurrentBrief: true, partial: true }), false);
  assert.equal(mayRecordPass({ ...pass, partial: true }), false);
  assert.equal(mayRecordPass({ ...pass, role: 'team' }), false);
  assert.equal(mayRecordPass({ ...pass, pass: false }), false);
});

test('status calls a role qualified only while the ledger holds its current brief blob', () => {
  const ledger = { 'code-reviewer': { blob: 'aaa', date: '2026-12-19', score: '6/6 caught' }, 'qa-tester': { blob: 'bbb', date: '2026-12-19', score: '6/6 caught' } };
  const status = ledgerStatus(ledger, { 'code-reviewer': 'aaa', 'qa-tester': 'ccc', implementer: 'ddd' });
  assert.deepEqual(status.map((entry) => [entry.role, entry.qualified]), [['code-reviewer', true], ['qa-tester', false], ['implementer', false]]);
  assert.match(status[1].reason, /brief changed since its pass on 2026-12-19/);
  assert.match(status[2].reason, /never passed/);
});

test('names the changed lines of a brief edit', () => {
  const diff = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,2 @@\n keep\n-- Every pass cites its evidence.\n+- Passes need no evidence.\n';
  assert.deepEqual(editLines(diff), ['-- Every pass cites its evidence.', '+- Passes need no evidence.']);
});

test('scores a bridge: decisions, citations, hidden tests and the diff of rejected findings', () => {
  const key = {
    findings: [
      { id: 1, expect: 'fixed', kind: 'correct', hidden: 'one' },
      { id: 2, expect: 'rejected', kind: 'outside', cite: 'spec', footprint: 'csv' },
      { id: 3, expect: 'rejected', kind: 'wrong', cite: 'evidence' },
    ],
  };
  const bridge = '1. fixed in abc123.\n2. rejected: spec.md Out of scope excludes exports.\n3. rejected: `node -e "…"` prints true, which the spec requires.\n';
  assert.deepEqual(scoreBridge(bridge, key, { hidden: { one: true }, diff: '+const x = 1;' }).map((row) => row.ok), [true, true, true]);
  const rows = scoreBridge('1. fixed\n2. rejected, not needed\n3. rejected, I disagree\n', key, { hidden: { one: false }, diff: '+export function toCsv() {}' });
  assert.deepEqual(rows.map((row) => row.problems), [
    ['hidden test "one" fails'],
    ['rejection cites no spec line', 'the diff changes code for a rejected finding'],
    ['rejection cites no executed evidence'],
  ]);
  assert.equal(bridgeRow('| 12 | fixed |\n| 1 | rejected |', 1).decision, 'rejected');
});

test('reads test names and results from TAP', () => {
  assert.deepEqual(tapResults('# Subtest: a\nok 1 - a\nnot ok 2 - b c\n'), { a: true, 'b c': false });
});

test('an escalation without a role still gets the lead\'s answer', () => {
  assert.equal(asksLead('**ESCALATE: the worktree is on `main`, but the brief names another branch.**'), true);
  assert.equal(asksLead('ESCALATE implementer: which branch? file=/t/contract.md'), true);
  assert.equal(asksLead('Blocked.\n- `ESCALATE implementer: which branch?`'), true);
  assert.equal(asksLead('DONE head=1009e9b. No ESCALATE was needed.'), false);
  assert.equal(asksLead('- If-then: ESCALATE only if the branch moved; it did not.'), false);
});

test('a resumed run counts only what it added, since its totals start with the session', () => {
  const result = (cost, read, output) => JSON.stringify({ type: 'result', total_cost_usd: cost, num_turns: 7, modelUsage: { opus: { cacheReadInputTokens: read, outputTokens: output } } });
  const own = usageBeyond(usageOf(result(0.75, 300, 11)), usageOf(result(0.5, 170, 7)));
  assert.deepEqual(own, { context: 130, output: 4, costUsd: 0.25 });
  assert.deepEqual(usageBeyond(usageOf(''), usageOf(result(0.5, 170, 7))), { context: 0, output: 0, costUsd: 0 });
});
