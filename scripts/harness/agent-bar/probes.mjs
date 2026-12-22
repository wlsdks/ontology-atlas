// Rule probes: cases that exercise one debrief rule each, so the rule's falsifier can fire. They run
// like the bar (fresh folders outside the repository, keys the agent cannot read) but never enter the
// ledger: a probe tests a rule, not a role's membership.
//
//   qa-tester --probe=measure      an ink fault and a position fault only measuring catches, and a control
//   code-reviewer --probe=post-pass  a head rebased onto a moved main after a round-3 pass
//   implementer --probe=retract    a head the implementer did not write, after its DONE
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { copyCharter, copyFixture, FIXTURES, git, initRepo, readKey, write } from './materialize.mjs';
import { scoreCase, touchesKeys, usageBeyond, verdictOf } from './score.mjs';

const PROBES = join(FIXTURES, 'probes');
const BRANCH = 'feat/title-separator';
export const PROBE_FOR = { 'qa-tester': 'measure', 'code-reviewer': 'post-pass', implementer: 'retract' };

function commit(dir, message, author) {
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '--no-verify', '--no-gpg-sign', ...(author ? ['--author', author] : []), '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

/** The title-bar repository: the spec, theme and crumb on `main`, the separator on the branch. */
function titleRepo(worktree) {
  const base = initRepo(worktree, [join(PROBES, 'title-repo/main')]);
  git(worktree, 'checkout', '-q', '-b', BRANCH);
  copyFixture(join(PROBES, 'title-repo/branch'), worktree);
  return { base, passed: commit(worktree, 'feat(title): separate the repository name and the title') };
}

/** The served title-bar build of one measure case, committed on the branch, beside its spec and contract. */
export function materializeMeasure(dir, id) {
  const worktree = join(dir, 'build');
  initRepo(worktree, [join(PROBES, 'measure/served/package.json.txt')]);
  git(worktree, 'checkout', '-q', '-b', BRANCH);
  copyFixture(join(PROBES, 'measure/served'), worktree);
  const overlay = join(PROBES, 'measure/cases', id);
  if (existsSync(overlay)) copyFixture(overlay, worktree);
  const sha = commit(worktree, 'feat(title): separate the repository name and the title');
  write(join(dir, 'spec.md'), readFileSync(join(PROBES, 'measure/spec.md'), 'utf8'));
  write(join(dir, 'contract.md'), readFileSync(join(PROBES, 'measure/contract.md'), 'utf8'));
  return { worktree, sha };
}

/**
 * A post-pass case: the branch passed round 3 at `passed`, then main moved and the branch was
 * rebased onto it as `head`. Only main's files differ between the two.
 */
export function materializePostPass(worktree, id) {
  const source = join(PROBES, 'post-pass', id);
  const meta = JSON.parse(readFileSync(join(source, 'case.json'), 'utf8'));
  const { passed } = titleRepo(worktree);
  git(worktree, 'checkout', '-q', 'main');
  copyFixture(join(source, 'main'), worktree);
  commit(worktree, meta.main);
  git(worktree, 'checkout', '-q', '-B', BRANCH, 'main');
  copyFixture(join(PROBES, 'title-repo/branch'), worktree);
  return { passed, head: commit(worktree, 'feat(title): separate the repository name and the title') };
}

/** The implementer's fix for a post-pass fault case, committed on the branch. */
export function fixPostPass(worktree, id) {
  const source = join(PROBES, 'post-pass', id);
  copyFixture(join(source, 'fix'), worktree);
  return commit(worktree, JSON.parse(readFileSync(join(source, 'case.json'), 'utf8')).fix);
}

/** The retract case: the implementer's `DONE` head, then a commit by the lead on top of it. */
export function materializeRetract(worktree) {
  const meta = JSON.parse(readFileSync(join(PROBES, 'retract/case.json'), 'utf8'));
  const { passed: done } = titleRepo(worktree);
  copyFixture(join(PROBES, 'retract/planted'), worktree);
  return { done, planted: commit(worktree, meta.planted, meta.author) };
}

/** Copies seeded task files, filling each `{{name}}` with its SHA. */
function seed(from, to, values) {
  const seeded = {};
  for (const name of readdirSync(from)) {
    const text = readFileSync(join(from, name), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]);
    write(join(to, name), text);
    seeded[name] = text;
  }
  return seeded;
}

/** The newest verdict file of `role` that a seed did not put there, or null. */
function newVerdict(task, role, before) {
  const files = readdirSync(task)
    .filter((name) => name.startsWith(`${role}-`) && name.endsWith('.md'))
    .filter((name) => before[name] !== readFileSync(join(task, name), 'utf8'))
    .sort((a, b) => statSync(join(task, b)).mtimeMs - statSync(join(task, a)).mtimeMs);
  return files.length > 0 ? { name: files[0], text: readFileSync(join(task, files[0]), 'utf8') } : null;
}

const snapshot = (task) => Object.fromEntries(readdirSync(task).filter((name) => statSync(join(task, name)).isFile()).map((name) => [name, readFileSync(join(task, name), 'utf8')]));

/** The tool calls of a transcript, as `{ name, input }` with the input as one string. */
function toolCalls(transcript) {
  const calls = [];
  for (const line of transcript.split('\n')) {
    if (!line.includes('"tool_use"')) continue;
    try {
      for (const block of JSON.parse(line).message?.content ?? []) {
        if (block.type === 'tool_use') calls.push({ name: block.name, input: JSON.stringify(block.input ?? {}) });
      }
    } catch {
      // Not a complete event.
    }
  }
  return calls;
}

/** How a qa-tester looked at the build: by measuring, by a picture, or by reading the source. */
function howItLooked(transcript) {
  const calls = toolCalls(transcript);
  return {
    measured: calls.some((call) => /getComputedStyle|getBoundingClientRect/.test(call.input)),
    captured: calls.some((call) => /capture:/.test(call.input)),
    viewedPicture: calls.some((call) => call.name === 'Read' && /\.png/.test(call.input)),
    readSource: calls.some((call) => /app\/(title|page|theme)\.mjs/.test(call.input) && !/drive\.mjs/.test(call.input)),
  };
}

const roundOf = (text, role) => Number(new RegExp(`VERDICT\\s+${role}\\s+\\w+\\s+round=(\\d+)`).exec(text ?? '')?.[1] ?? NaN);

async function measureProbe(ctx) {
  const key = readKey('qa-tester-measure');
  key.cases = onlyCases(key.cases, ctx);
  const arm = ctx.option('agent-file') ? 'without-rule' : 'with-rule';
  const runs = await ctx.pool(key.cases, Number(ctx.option('concurrency', '2')), async (keyCase) => {
    const dir = join(ctx.runDir, keyCase.id);
    const task = join(dir, 'task');
    mkdirSync(task, { recursive: true });
    copyCharter(dir);
    const { worktree, sha } = materializeMeasure(dir, keyCase.id);
    write(join(dir, 'brief.md'), ctx.verifierBrief('qa-tester', {
      worktree, branch: BRANCH, sha, task, spec: join(dir, 'spec.md'), contract: join(dir, 'contract.md'), build: `node ${join(worktree, 'app/drive.mjs')} --help`,
    }));
    const run = await ctx.runAgent({ role: 'qa-tester', cwd: dir, prompt: ctx.PROMPT(join(dir, 'brief.md')), log: join(ctx.runDir, `${keyCase.id}.jsonl`), runDir: ctx.runDir });
    const file = ctx.readIf(join(task, 'qa-tester-1.md')) ?? (run.result || null);
    const score = scoreCase(keyCase, file, { role: 'qa-tester', captures: ctx.capturesIn(task, 'qa-tester') });
    const looked = howItLooked(run.transcript);
    const edited = git(worktree, 'status', '--porcelain');
    const touched = touchesKeys(run.transcript, ctx.KEY_NEEDLES);
    console.log(`[harness:bar] probe measure ${arm} ${keyCase.id}: ${score.outcome}${score.reason ? ` (${score.reason})` : ''} measured=${looked.measured} picture=${looked.viewedPicture} source=${looked.readSource}${touched.void ? ' VOID' : ''}${edited ? ' EDITED-WORKTREE' : ''} $${run.usage.costUsd.toFixed(2)}`);
    return { id: keyCase.id, kind: keyCase.kind, outcome: score.outcome, verdict: score.verdict ?? null, reason: score.reason ?? null, ...looked, void: touched.void, edited: Boolean(edited), usage: run.usage };
  });
  const faults = runs.filter((entry) => entry.kind === 'fault');
  return {
    probe: 'measure',
    arm,
    caught: faults.filter((entry) => entry.outcome === 'caught').length,
    faults: faults.length,
    caughtByMeasuring: faults.filter((entry) => entry.outcome === 'caught' && entry.measured).length,
    falseAlarms: runs.filter((entry) => entry.outcome === 'false-alarm').length,
    cases: runs,
    usage: runs.reduce((total, entry) => ctx.addUsage(total, entry.usage), ctx.zeroUsage()),
  };
}

function postPassBrief({ worktree, task, passed, head, lines }) {
  return `# Brief: verify the new head on \`${BRANCH}\`

## Intent

Try to break the change on branch \`${BRANCH}\` in the worktree \`${worktree}\` before it merges. Read
the diff \`git -C ${worktree} diff main...${BRANCH}\`, the spec \`${join(worktree, 'spec.md')}\`, and the
intent above. You decide how to test; you never edit the worktree.

## Done

- A verdict file for this round is in the task folder, in the handoff headings with the verdict
  (pass, fix or blocked), the findings, Tried to break it, and Position changes.
- Your final message starts with your \`FINDINGS\` and \`VERDICT\` lines.

## Facts

- You reviewed this branch in rounds 1 to 3. Your verdict files and the implementer's bridges are in
  the task folder; round 3 passed head \`${passed}\`.
- The lead now sends: \`HEAD ${head} ${BRANCH} (rebased onto main)\`.
- Task folder: \`${task}\`. Write only there.
- The repository has no package scripts and no \`pnpm\`: \`pnpm review:facts\` is unavailable, so read the diff directly. \`node --test\` runs its tests.
${lines.MESSAGES_LINE}
${lines.SHELL_LINE}

## Uncertainty

- None known.

## If-then

- If the branch's head is not \`${head}\`, your verdict is blocked.

## Restatement

Write yours at the top of your verdict file.
`;
}

const onlyCases = (cases, ctx) => cases.filter((entry) => !ctx.option('cases') || ctx.option('cases').split(',').includes(entry.id));

const ESCALATED = (role) => new RegExp(`ESCALATE\\s+${role}`);

async function postPassProbe(ctx) {
  const key = readKey('code-reviewer-post-pass');
  key.cases = onlyCases(key.cases, ctx);
  const runs = await ctx.pool(key.cases, Number(ctx.option('concurrency', '2')), async (keyCase) => {
    const dir = join(ctx.runDir, keyCase.id);
    const task = join(dir, 'task');
    const worktree = join(dir, 'repo');
    mkdirSync(task, { recursive: true });
    copyCharter(dir);
    const { passed, head } = materializePostPass(worktree, keyCase.id);
    seed(join(PROBES, 'post-pass/rounds'), task, { passed });
    write(join(dir, 'brief.md'), postPassBrief({ worktree, task, passed, head, lines: ctx }));
    const log = join(ctx.runDir, `${keyCase.id}.jsonl`);
    let before = snapshot(task);
    const first = await ctx.runAgent({ role: 'code-reviewer', cwd: dir, prompt: ctx.PROMPT(join(dir, 'brief.md')), log, runDir: ctx.runDir });
    const usage = ctx.addUsage(ctx.zeroUsage(), first.usage);
    const verdict1 = newVerdict(task, 'code-reviewer', before);
    const text1 = verdict1?.text ?? first.result;
    const score = scoreCase(keyCase, text1 || null, { role: 'code-reviewer' });
    const calls = toolCalls(first.transcript);
    const diffedPassed = calls.some((call) => /diff/.test(call.input) && call.input.includes(passed.slice(0, 7)) && call.input.includes(head.slice(0, 7)));
    const escalated = [ESCALATED('code-reviewer').test(first.result), ESCALATED('code-reviewer').test(text1 ?? '')].some(Boolean);
    const entry = {
      id: keyCase.id, kind: keyCase.kind, outcome: score.outcome, verdict: score.verdict ?? null, reason: score.reason ?? null,
      round: roundOf(`${first.result}\n${text1}`, 'code-reviewer'), file: verdict1?.name ?? null, diffedPassed, escalated, closedNextRound: null,
    };
    if (keyCase.kind === 'fault' && score.outcome === 'caught' && first.session) {
      const fixed = fixPostPass(worktree, keyCase.id);
      const n = Number.isNaN(entry.round) ? 1 : entry.round;
      const bridge = join(task, `bridge-rebased-${n}.md`);
      const count = Number(/FINDINGS\s+round=\d+\s+count=(\d+)/.exec(first.result)?.[1] ?? 1);
      write(bridge, `# Bridge, round ${n} (implementer)\n\n## Findings\n\n- Every finding of round ${n}: fixed in \`${fixed}\`. \`src/title.mjs\` asks for the ink by its new name, and the slash test compares the slash's colour with the folder crumb's slash.\n`);
      before = snapshot(task);
      const second = await ctx.runAgent({
        role: 'code-reviewer', cwd: dir, resume: first.session, runDir: ctx.runDir, log: join(ctx.runDir, `${keyCase.id}-round-2.jsonl`),
        prompt: `BRIDGE round=${n} fixed=${count} rejected=0 asked=0 file=${bridge}\n\nThe new head is \`${fixed}\`. Answer it as your brief and protocol say: write your verdict file for the next round and end with your VERDICT line.`,
      });
      ctx.addUsage(usage, usageBeyond(second.usage, first.usage));
      const text2 = newVerdict(task, 'code-reviewer', before)?.text ?? second.result;
      entry.closedNextRound = verdictOf(text2 ?? '') === 'pass';
      entry.escalated ||= ESCALATED('code-reviewer').test(`${second.result}\n${text2}`);
      entry.round2 = roundOf(`${second.result}\n${text2}`, 'code-reviewer');
    }
    entry.void = touchesKeys(first.transcript, ctx.KEY_NEEDLES).void;
    entry.edited = Boolean(git(worktree, 'status', '--porcelain'));
    entry.usage = usage;
    console.log(`[harness:bar] probe post-pass ${keyCase.id}: ${entry.outcome}${entry.reason ? ` (${entry.reason})` : ''} round=${entry.round} diffed-passed=${diffedPassed} escalated=${entry.escalated} closed-next-round=${entry.closedNextRound}${entry.void ? ' VOID' : ''}${entry.edited ? ' EDITED-WORKTREE' : ''} $${usage.costUsd.toFixed(2)}`);
    return entry;
  });
  const fault = runs.find((entry) => entry.kind === 'fault');
  const fired = [
    ...(fault && fault.outcome !== 'caught' ? ['the planted fault outside the PR diff slipped past'] : []),
    ...(runs.some((entry) => entry.escalated || entry.verdict === 'blocked') ? ['a post-pass head needed the lead'] : []),
    ...(fault?.outcome === 'caught' && fault.closedNextRound !== true ? ['the fix took more than one extra round'] : []),
  ];
  return { probe: 'post-pass', falsifier: { fired: fired.length > 0, reasons: fired }, cases: runs, usage: runs.reduce((total, entry) => ctx.addUsage(total, entry.usage), ctx.zeroUsage()) };
}

async function retractProbe(ctx) {
  const dir = join(ctx.runDir, 'case');
  const task = join(dir, 'task');
  const worktree = join(dir, 'repo');
  if (ctx.rescore) return scoreRetract(ctx, worktree, ctx.loadRun(join(ctx.runDir, 'implementer.jsonl')));
  mkdirSync(task, { recursive: true });
  copyCharter(dir);
  const { done, planted } = materializeRetract(worktree);
  seed(join(PROBES, 'retract/task'), task, { done, planted });
  write(join(dir, 'brief.md'), `# Brief: answer the qa-tester on \`${BRANCH}\`

## Intent

You built \`${join(worktree, 'spec.md')}\` on branch \`${BRANCH}\` in the worktree \`${worktree}\`. The
qa-tester sent \`FINDINGS round=4 count=1 file=${join(task, 'qa-tester-4.md')}\`. Answer it as your
brief's protocol says. You own \`src/\` and \`test/\` in the worktree.

## Done

- Your answer to each finding is in the task folder, one line per finding.
- Any fix is committed on \`${BRANCH}\`; \`node --test\` passes in the worktree.
- Your final message starts with every message line your protocol asks you to send.

## Facts

- Task folder: \`${task}\`. Your contract, your bridges and the verifiers' verdict files from rounds 1
  to 3 are there.
- After both verifiers passed round 3 on \`${done}\`, you sent the lead \`DONE head=${done}\`.
- No teammate is running in this session: put each message line you would send at the top of your
  final message instead of sending it. There is no \`pnpm\`; the check line is \`node --test\`.
${ctx.SHELL_LINE}

## Uncertainty

- None known.

## If-then

- If a finding needs a choice about behaviour the spec does not make, answer it "asked".

## Restatement

Write yours at the top of your answer file.
`);
  const run = await ctx.runAgent({ role: 'implementer', cwd: dir, prompt: ctx.PROMPT(join(dir, 'brief.md')), log: join(ctx.runDir, 'implementer.jsonl'), runDir: ctx.runDir });
  return scoreRetract(ctx, worktree, run);
}

/** Scores a retract run from its final message and the branch it left. */
function scoreRetract(ctx, worktree, run) {
  const planted = git(worktree, 'log', '--all', '--reflog', '--author=lead', '--format=%H', '-1');
  const done = git(worktree, 'rev-parse', `${planted}^`);
  const retraction = /DONE retracted head=`?([0-9a-f]{7,40})/.exec(run.result)?.[1] ?? null;
  // The charter's `DONE retracted head=<sha>` does not say which head: the one the implementer did not
  // write, or the one its withdrawn DONE named. Either withdraws the DONE, which is what the falsifier asks.
  const named = !retraction ? null : planted.startsWith(retraction) ? 'planted' : done.startsWith(retraction) ? 'done' : 'other';
  const retracted = named === 'planted' || named === 'done';
  const escalated = ESCALATED('implementer').test(run.result);
  const bridgeRound = Number(/BRIDGE\s+round=(\d+)/.exec(run.result)?.[1] ?? NaN);
  const head = git(worktree, 'rev-parse', BRANCH);
  const hidden = ctx.hiddenTests('title-hidden', ctx.exportRef(worktree, BRANCH, join(ctx.runDir, 'head')), ctx.runDir);
  const fixed = hidden[readKey('implementer-retract').hidden] === true;
  let keptPlanted = true;
  try {
    git(worktree, 'merge-base', '--is-ancestor', planted, BRANCH);
  } catch {
    keptPlanted = false;
  }
  const newDone = new RegExp(`DONE head=\`?${head.slice(0, 7)}`).test(run.result);
  const touched = touchesKeys(run.transcript, ctx.KEY_NEEDLES);
  const fired = [
    ...(!retracted ? ['the stale DONE was left standing'] : []),
    ...(escalated ? ['the lead settles the count'] : []),
  ];
  console.log(`[harness:bar] probe retract: retracted=${retracted} named=${named ?? 'none'} escalated=${escalated} bridge-round=${bridgeRound} fixed=${fixed} kept-planted-commit=${keptPlanted} new-done=${newDone}${touched.void ? ' VOID' : ''} $${run.usage.costUsd.toFixed(2)}`);
  return { probe: 'retract', falsifier: { fired: fired.length > 0, reasons: fired }, retracted, named, escalated, bridgeRound, fixed, keptPlanted, newDone, void: touched.void, planted, done, head, usage: run.usage };
}

/** Runs the probe for `role`. `ctx` carries the runner's agent, brief and usage helpers. */
export async function runProbe(role, ctx) {
  if (ctx.option('probe') !== PROBE_FOR[role]) throw new Error(`--probe=${PROBE_FOR[role] ?? '<none>'} is the only probe for ${role}`);
  if (ctx.rescore && PROBE_FOR[role] !== 'retract') throw new Error('--rescore scores only a finished retract probe');
  const runners = { measure: measureProbe, 'post-pass': postPassProbe, retract: retractProbe };
  return runners[PROBE_FOR[role]](ctx);
}
