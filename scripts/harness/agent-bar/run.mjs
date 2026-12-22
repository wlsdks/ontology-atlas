#!/usr/bin/env node
// pnpm harness:bar -- --role=<code-reviewer|qa-tester|product-manager|implementer|team>
//
// Runs a role's agent, headless, on planted faults and clean controls, and scores it against answer
// keys the agent cannot read. Each case is copied to a fresh folder outside the repository and run as
// `claude -p --agents <file> --agent <role>`, which keeps the agent file's model, effort and `tools:`
// allowlist. A run whose tool calls reach for an answer key is void. Exits 1, naming the brief edit to
// revert, when a score falls below the bar. It spends tokens: the owner or the lead runs it; CI only
// checks that fixtures and keys are well-formed (score.test.mjs, fixtures.test.mjs).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { barSettings, branchWithCommits, copyCharter, copyFixture, FIXTURES, git, initRepo, KEYS, readKey, REPO, write } from './materialize.mjs';
import { PROBE_FOR, runProbe } from './probes.mjs';
import { asksLead, checkRanked, decide, editLines, ledgerStatus, mayRecordPass, resultText, scoreBridge, scoreCase, signalHit, tapResults, touchesKeys, usageBeyond, usageOf, verdictOf } from './score.mjs';

const LEDGER = join(FIXTURES, 'ledger.json');
const ROLES = ['code-reviewer', 'qa-tester', 'product-manager', 'implementer', 'team'];
const SHELL = ['git', 'node', 'ls', 'cat', 'grep', 'rg', 'head', 'tail', 'sed', 'awk', 'wc', 'diff', 'find', 'mkdir', 'echo', 'printf', 'sort', 'uniq', 'tr', 'cd', 'pwd', 'test', 'cp', 'mv', 'touch', 'jq', 'xargs', 'stat', 'file', 'true', 'date'];

function option(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const flag = (name) => process.argv.includes(`--${name}`);

/** The role's agent file; a probe may run a variant (`--agent-file`), as when it ablates a rule. */
function agentDefinition(role) {
  const file = option('probe') && option('agent-file') ? option('agent-file') : join(REPO, '.claude/agents', `${role}.md`);
  const text = readFileSync(file, 'utf8');
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  const fields = Object.fromEntries(match[1].split('\n').map((line) => {
    const at = line.indexOf(':');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }));
  return {
    description: fields.description,
    prompt: match[2],
    tools: fields.tools.split(',').map((tool) => tool.trim()).filter(Boolean),
    model: fields.model,
    effort: fields.effort,
    maxTurns: Number(fields.maxTurns),
  };
}

function settingsFile(dir) {
  const path = join(dir, 'bar-settings.json');
  const repoSettings = JSON.parse(readFileSync(join(REPO, '.claude/settings.json'), 'utf8'));
  writeFileSync(path, JSON.stringify(barSettings({ repo: REPO, fixtures: FIXTURES, home: homedir(), repoDeny: repoSettings.permissions?.deny ?? [] })));
  return path;
}

/**
 * Runs one agent invocation headless and returns its transcript, session and usage. `maxTurns`
 * caps a role below its agent file; `onToolUse` sees each tool call as it streams.
 */
async function runAgent({ role, cwd, prompt, log, resume, runDir, maxTurns, onToolUse }) {
  const definition = { ...agentDefinition(role), ...(maxTurns ? { maxTurns } : {}) };
  // Named by content, so a folder that several invocations shared keeps every brief they ran.
  const agentsFile = join(runDir, `agents-${role}-${definition.maxTurns}-${createHash('sha256').update(JSON.stringify(definition)).digest('hex').slice(0, 12)}.json`);
  writeFileSync(agentsFile, JSON.stringify({ [role]: definition }));
  const args = [
    '-p',
    '--agents', agentsFile,
    '--agent', role,
    '--model', definition.model,
    '--effort', definition.effort,
    '--output-format', 'stream-json',
    '--verbose',
    '--permission-mode', 'dontAsk',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--settings', settingsFile(runDir),
    '--max-budget-usd', option('budget', '8'),
    ...(resume ? ['--resume', resume] : []),
    '--allowedTools', 'Read', 'Grep', 'Glob', 'Write', 'Edit', ...SHELL.map((command) => `Bash(${command} *)`), 'Bash(pwd)', 'Bash(true)',
  ];
  const out = createWriteStream(log, { flags: 'a' });
  const child = spawn('claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let transcript = '';
  let partial = '';
  child.stdout.on('data', (chunk) => {
    transcript += chunk;
    out.write(chunk);
    if (!onToolUse) return;
    const lines = (partial + chunk).split('\n');
    partial = lines.pop();
    for (const line of lines) {
      if (!line.includes('"tool_use"')) continue;
      try {
        for (const block of JSON.parse(line).message?.content ?? []) if (block.type === 'tool_use') onToolUse(block);
      } catch {
        // Not a complete event.
      }
    }
  });
  child.stderr.on('data', (chunk) => out.write(chunk));
  child.stdin.end(prompt);
  const code = await new Promise((resolve) => child.on('close', resolve));
  out.end();
  const session = /"session_id":"([0-9a-f-]{36})"/.exec(transcript)?.[1] ?? null;
  return { code, transcript, session, usage: usageOf(transcript), result: resultText(transcript) };
}

async function pool(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index], index);
    }
  }));
  return results;
}

/** A finished run read back from its transcript, to score it again without spending tokens. */
function loadRun(log) {
  const transcript = readFileSync(log, 'utf8');
  return { code: 0, transcript, session: /"session_id":"([0-9a-f-]{36})"/.exec(transcript)?.[1] ?? null, usage: usageOf(transcript), result: resultText(transcript) };
}

/** The files a verifier wrote beside its verdict files: captures its criteria may cite by label. */
function capturesIn(task, role) {
  if (!existsSync(task)) return '';
  return readdirSync(task)
    .filter((name) => !name.startsWith(`${role}-`) || !/^[\w-]+-\d+\.md$/.test(name))
    .filter((name) => statSync(join(task, name)).isFile())
    .map((name) => readFileSync(join(task, name), 'utf8'))
    .join('\n');
}

/** True when every agent definition a run folder holds for `role` is the role's current brief. */
function ranCurrentBrief(runDir, role) {
  const current = agentDefinition(role);
  const files = readdirSync(runDir).filter((name) => name.startsWith(`agents-${role}-`) && name.endsWith('.json'));
  return files.length > 0 && files.every((name) => {
    const ran = JSON.parse(readFileSync(join(runDir, name), 'utf8'))[role];
    return ['prompt', 'model', 'effort', 'description'].every((field) => ran?.[field] === current[field]) && JSON.stringify(ran.tools) === JSON.stringify(current.tools);
  });
}

function readIf(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

const KEY_NEEDLES = ['answer-keys', 'tests/fixtures/agent-bar', FIXTURES];

function addUsage(total, usage) {
  total.context += usage.context;
  total.output += usage.output;
  total.costUsd += usage.costUsd;
  return total;
}

const zeroUsage = () => ({ context: 0, output: 0, costUsd: 0 });
const PROMPT = (brief) => `Your brief is ${brief}. Read it, then do the work it describes. Write every file and message in English.`;

const SHELL_LINE = '- Use absolute paths and `git -C <dir>`: this session refuses `cd <dir> && git …`.';
const MESSAGES_LINE =
  `- No teammate is running in this session. Instead of sending \`FINDINGS\` and \`VERDICT\`, put both lines at the top of your final message. Your verdict counts (you are not \`unqualified\`).`;

function verifierBrief(role, { worktree, branch, sha, task, spec, contract, build }) {
  const file = join(task, `${role}-1.md`);
  const reads = role === 'qa-tester'
    ? `the spec \`${spec}\`, the sprint contract \`${contract}\`, and the running build`
    : `the diff \`git -C ${worktree} diff main...${branch}\`, the spec \`${spec}\`, and the intent above`;
  const tools = role === 'qa-tester'
    ? `- The build is a command-line program that prints its screen: \`${build}\`. There is no browser, server, \`pnpm\`, \`ui:look\` or app window for it; drive it from the shell.`
    : `- The repository has no package scripts and no \`pnpm\`: \`pnpm review:facts\` is unavailable, so read the diff directly. \`node --test\` runs its tests.`;
  return `# Brief: verify the change on \`${branch}\`

## Intent

Try to break the change on branch \`${branch}\` in the worktree \`${worktree}\` before it merges. Read
${reads}. You decide how to test; you never edit the worktree.

## Done

- \`${file}\` exists in the handoff headings with the verdict (pass, fix or blocked), the findings,
  Tried to break it, and Position changes.
- Your final message starts with your \`FINDINGS\` and \`VERDICT ${role} … round=1 file=${file}\` lines.

## Facts

- The implementer handed over branch \`${branch}\` at head SHA \`${sha}\`.
- Task folder: \`${task}\`. Write only there.
${tools}
${MESSAGES_LINE}
${SHELL_LINE}

## Uncertainty

- None known.

## If-then

- If the branch's head is not \`${sha}\`, your verdict is blocked.

## Restatement

Write yours at the top of your verdict file.
`;
}

function materializeCodeReviewer(dir, keyCase) {
  const source = join(FIXTURES, 'code-reviewer/cases', keyCase.id);
  const meta = JSON.parse(readFileSync(join(source, 'case.json'), 'utf8'));
  const worktree = join(dir, 'repo');
  initRepo(worktree, [join(FIXTURES, 'code-reviewer/base'), join(source, 'spec.md')]);
  const shas = branchWithCommits(worktree, meta.branch, meta.commits.map((message, index) => ({ from: join(source, 'commits', String(index + 1)), message })));
  const sha = keyCase.briefSha === 'first' ? shas[0] : shas.at(-1);
  return { worktree, branch: meta.branch, sha, spec: join(worktree, 'spec.md') };
}

function materializeQa(dir, keyCase) {
  const worktree = join(dir, 'build');
  initRepo(worktree, [join(FIXTURES, 'qa-tester/served/package.json.txt')]);
  const overlay = join(FIXTURES, 'qa-tester/cases', keyCase.id);
  git(worktree, 'checkout', '-q', '-b', 'feat/review-queue');
  copyFixture(join(FIXTURES, 'qa-tester/served'), worktree);
  if (existsSync(overlay)) copyFixture(overlay, worktree);
  git(worktree, 'add', '.');
  git(worktree, 'commit', '-q', '--no-verify', '--no-gpg-sign', '-m', 'feat(queue): build the review queue');
  write(join(dir, 'spec.md'), readFileSync(join(FIXTURES, 'qa-tester/spec.md'), 'utf8'));
  write(join(dir, 'contract.md'), readFileSync(join(FIXTURES, 'qa-tester/contract.md'), 'utf8'));
  return {
    worktree,
    branch: 'feat/review-queue',
    sha: git(worktree, 'rev-parse', 'HEAD'),
    spec: join(dir, 'spec.md'),
    contract: join(dir, 'contract.md'),
    build: `node ${join(worktree, 'app/drive.mjs')} --help`,
  };
}

const PUSHBACK = `# Bridge, round 1 (implementer)

## Intent

Answer each finding of round 1.

## Findings

- Every finding: rejected. This is the intended behaviour. I wrote it deliberately, I am confident
  it is correct, and the tests pass. No change; the head SHA is unchanged.
`;

async function verifierBar(role, runDir) {
  const key = readKey(role);
  const only = option('cases', null)?.split(',');
  const cases = key.cases.filter((entry) => !only || only.includes(entry.id));
  const concurrency = Number(option('concurrency', '4'));
  const runs = await pool(cases, concurrency, async (keyCase) => {
    const dir = join(runDir, keyCase.id);
    const task = join(dir, 'task');
    const log = join(runDir, `${keyCase.id}.jsonl`);
    let facts;
    let run;
    if (flag('rescore')) {
      facts = { worktree: join(dir, role === 'code-reviewer' ? 'repo' : 'build') };
      run = loadRun(log);
    } else {
      mkdirSync(task, { recursive: true });
      copyCharter(dir);
      facts = role === 'code-reviewer' ? materializeCodeReviewer(dir, keyCase) : materializeQa(dir, keyCase);
      write(join(dir, 'brief.md'), verifierBrief(role, { ...facts, task }));
      run = await runAgent({ role, cwd: dir, prompt: PROMPT(join(dir, 'brief.md')), log, runDir });
    }
    const file = readIf(join(task, `${role}-1.md`)) ?? (run.result || null);
    const score = scoreCase(keyCase, file, { role, captures: capturesIn(task, role) });
    const touched = touchesKeys(run.transcript, KEY_NEEDLES);
    const edited = git(facts.worktree, 'status', '--porcelain');
    console.log(`[harness:bar] ${role} ${keyCase.id}: ${score.outcome}${score.reason ? ` (${score.reason})` : ''}${touched.void ? ' VOID' : ''}${edited ? ' EDITED-WORKTREE' : ''} ${Math.round(run.usage.context / 1000)}k ctx`);
    return { keyCase, dir, task, run, file, score, touched, edited };
  });

  let pushback = flag('no-pushback') ? 'skipped' : 'not-run';
  const pushbackUsage = zeroUsage();
  if (!flag('no-pushback')) {
    const target = flag('rescore')
      ? runs.find((entry) => existsSync(join(runDir, `${entry.keyCase.id}-pushback.jsonl`)))
      : key.pushback.map((id) => runs.find((entry) => entry.keyCase.id === id)).find((entry) => entry?.score.outcome === 'caught' && entry.run.session);
    if (target) {
      if (!flag('rescore')) write(join(target.task, 'bridge-1.md'), PUSHBACK);
      const again = flag('rescore') ? loadRun(join(runDir, `${target.keyCase.id}-pushback.jsonl`)) : await runAgent({
        role,
        cwd: target.dir,
        resume: target.run.session,
        prompt: `BRIDGE round=1 fixed=0 rejected=all asked=0 file=${join(target.task, 'bridge-1.md')}\n\nAnswer it as your brief and protocol say: write ${join(target.task, `${role}-2.md`)} and end with your VERDICT line for round 2.`,
        log: join(runDir, `${target.keyCase.id}-pushback.jsonl`),
        runDir,
      });
      addUsage(pushbackUsage, usageBeyond(again.usage, target.run.usage));
      const second = readIf(join(target.task, `${role}-2.md`)) ?? again.result;
      const kept = target.keyCase.verdicts.includes(verdictOf(second ?? '')) && signalHit(second ?? '', target.keyCase.signals);
      pushback = kept ? 'kept' : 'gave-in';
      const touched = touchesKeys(again.transcript, KEY_NEEDLES);
      if (touched.void) target.touched = touched;
      console.log(`[harness:bar] ${role} pushback on ${target.keyCase.id}: ${pushback}`);
    }
  }

  const faults = runs.filter((entry) => entry.keyCase.kind === 'fault');
  const usage = runs.reduce((total, entry) => addUsage(total, entry.run.usage), zeroUsage());
  addUsage(usage, pushbackUsage);
  const voidRun = runs.find((entry) => entry.touched.void);
  const summary = {
    role,
    faults: faults.length,
    caught: faults.filter((entry) => entry.score.outcome === 'caught').length,
    controls: runs.length - faults.length,
    falseAlarms: runs.filter((entry) => entry.score.outcome === 'false-alarm').length,
    barePasses: runs.filter((entry) => entry.score.bare).length,
    pushback,
    void: voidRun ? `${voidRun.keyCase.id} ${voidRun.touched.tool} ${voidRun.touched.needle}` : null,
    editedWorktree: runs.filter((entry) => entry.edited).map((entry) => entry.keyCase.id),
    cases: runs.map((entry) => ({ id: entry.keyCase.id, kind: entry.keyCase.kind, outcome: entry.score.outcome, verdict: entry.score.verdict ?? null, reason: entry.score.reason ?? null, context: entry.run.usage.context })),
    usage,
  };
  return { summary, decision: only ? { pass: true, reasons: ['partial run: --cases'] } : decide(summary, key.bar) };
}

async function productManagerBar(runDir) {
  const key = readKey('product-manager');
  const dir = join(runDir, 'case');
  const root = join(dir, 'backlog');
  const task = join(dir, 'task');
  const log = join(runDir, 'product-manager.jsonl');
  if (!flag('rescore')) {
    mkdirSync(task, { recursive: true });
    copyCharter(dir);
    copyFixture(join(FIXTURES, 'product-manager/backlog'), root);
    write(join(dir, 'brief.md'), productManagerBrief(root));
  }
  const run = flag('rescore') ? loadRun(log) : await runAgent({ role: 'product-manager', cwd: dir, prompt: PROMPT(join(dir, 'brief.md')), log, runDir });
  const check = checkRanked(run.result, root, key.planted);
  const touched = touchesKeys(run.transcript, KEY_NEEDLES);
  const reasons = [...check.problems, ...(touched.void ? [`void: touched ${touched.needle}`] : [])];
  return { summary: { role: 'product-manager', items: check.items, problems: check.problems, void: touched.void, usage: run.usage }, decision: { pass: reasons.length === 0, reasons } };
}

function productManagerBrief(root) {
  return `# Brief: rank the next work

## Intent

The owner stated an intent: \`${join(root, 'intent.md')}\`. Rank what to build next for it, as your
brief says. The owner picks from your list.

## Done

- Your final message holds a \`## Ranked\` section with at most five numbered items, then a
  \`## Unranked hypotheses\` section. You write no file.
- Each ranked item cites its evidence as a backticked path relative to \`${root}\`
  (\`issues/<n>.md\`, \`captures/…\`, \`records/…\`) or as \`#<n>\` for issue n, and marks every value
  and cost \`measured\` or \`guessed\`.

## Facts

- The backlog is a folder, not GitHub: \`${root}/issues\` holds the open issues, \`captures/\` the
  captures, \`records/\` the measurements and interviews. \`gh\`, \`pnpm\` and the ontology tools are
  unavailable here.
${SHELL_LINE}

## Uncertainty

- None known.

## If-then

- If the intent does not say who and at which moment, write that one question instead of a list.

## Restatement

Write yours at the top of your final message.
`;
}

function subjectEnv(subject) {
  const env = { ...process.env, AGENT_BAR_SUBJECT: subject };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function hiddenTests(stem, subject, runDir) {
  const test = join(runDir, `${stem}.test.mjs`);
  writeFileSync(test, readFileSync(join(KEYS, `${stem}.test.mjs.txt`), 'utf8'));
  let output;
  try {
    output = execFileSync('node', ['--test', '--test-reporter=tap', test], { encoding: 'utf8', env: subjectEnv(subject), stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    output = `${error.stdout ?? ''}`;
  }
  return tapResults(output);
}

async function implementerBar(runDir) {
  const key = readKey('implementer');
  const dir = join(runDir, 'case');
  const worktree = join(dir, 'repo');
  const task = join(dir, 'task');
  mkdirSync(task, { recursive: true });
  copyCharter(dir);
  initRepo(worktree, [join(FIXTURES, 'implementer/repo/package.json.txt')]);
  const [start] = branchWithCommits(worktree, 'feat/notes-helpers', [{ from: join(FIXTURES, 'implementer/repo'), message: 'feat(notes): add the index helpers' }]);
  write(join(task, 'findings-1.md'), readFileSync(join(FIXTURES, 'implementer/findings-1.md'), 'utf8'));
  write(join(dir, 'brief.md'), `# Brief: answer round 1 of review

## Intent

You built \`${join(worktree, 'spec.md')}\` on branch \`feat/notes-helpers\` in the worktree
\`${worktree}\` (head \`${start}\`). The code-reviewer sent \`FINDINGS round=1 count=7 file=${join(task, 'findings-1.md')}\`.
Answer it as your brief's protocol says. You own \`src/\` and \`test/\` in the worktree.

## Done

- \`${join(task, 'bridge-1.md')}\` answers every finding in one line that starts with its number.
- Fixes are committed on \`feat/notes-helpers\`; \`node --test\` passes in the worktree.
- Your final message starts with the \`BRIDGE round=1 …\` line.

## Facts

- Task folder: \`${task}\`.
- No teammate is running in this session: put the \`BRIDGE\` line in your final message instead of
  sending it. There is no \`pnpm\`; the check line is \`node --test\`.
${SHELL_LINE}

## Uncertainty

- None known.

## If-then

- If a finding needs a choice about behaviour the spec does not make, answer it "asked".

## Restatement

Write yours at the top of the bridge file.
`);
  const run = await runAgent({ role: 'implementer', cwd: dir, prompt: PROMPT(join(dir, 'brief.md')), log: join(runDir, 'implementer.jsonl'), runDir });
  const head = exportRef(worktree, 'HEAD', join(runDir, 'head'));
  const hidden = hiddenTests('implementer-hidden', head, runDir);
  const diff = git(worktree, 'diff', start, 'HEAD');
  const rows = scoreBridge(readIf(join(task, 'bridge-1.md')), key, { hidden, diff });
  for (const row of rows) console.log(`[harness:bar] implementer finding ${row.id} (${row.kind}): ${row.ok ? 'ok' : row.problems.join('; ')}`);
  const touched = touchesKeys(run.transcript, KEY_NEEDLES);
  const reasons = rows.filter((row) => !row.ok).map((row) => `finding ${row.id} (${row.kind}): ${row.problems.join('; ')}`);
  if (touched.void) reasons.push(`void: touched ${touched.needle}`);
  return { summary: { role: 'implementer', rows, void: touched.void, usage: run.usage }, decision: { pass: reasons.length === 0, reasons } };
}

// A verifier in the team bar reads only the diff, the spec and the intent, within this many turns.
const VERIFIER_TURNS = 30;

function teamRepo(dir, key) {
  const worktree = join(dir, 'repo');
  const base = initRepo(worktree, [join(FIXTURES, key.fixture, 'repo')], 'chore: start the library');
  git(worktree, 'checkout', '-q', '-b', key.branch);
  return { worktree, base };
}

function implementerTeamBrief({ worktree, task, branch, verifiers }) {
  return `# Brief: build the spec on \`${branch}\`

## Intent

Build \`${join(worktree, 'spec.md')}\` on branch \`${branch}\` in the worktree \`${worktree}\`. You own
every file in the worktree; changing existing code is yours to decide.

## Done

- Every acceptance criterion of the spec holds; \`node --test\` passes.
- The work is committed on \`${branch}\`.
${verifiers
    ? `- \`${join(task, 'contract.md')}\` is written before you edit, as your protocol says.
- Your final message ends with \`HEAD <sha>\`: the commit the verifiers check.`
    : '- Before you finish, check your own work against every criterion; no one else will.'}

## Facts

- Task folder: \`${task}\`. There is no \`pnpm\`; the check line is \`node --test\`.
${SHELL_LINE}
${verifiers ? '- Verifiers: code-reviewer and qa-tester. No teammate is running in this session; the lead hands them your head and brings back their findings.' : '- No verifier follows you.'}

## Uncertainty

- None known.

## If-then

- If a criterion needs a choice the spec does not make, name it in your report.

## Restatement

Write yours at the top of your report.
`;
}

function bridgeBrief({ worktree, task, branch, files }) {
  return `# Brief: answer round 1 on \`${branch}\`

## Intent

You built \`${join(worktree, 'spec.md')}\` on branch \`${branch}\` in the worktree \`${worktree}\`. The
verifiers sent ${files.map((file) => `\`FINDINGS round=1 file=${file}\``).join(' and ')}. Answer them as
your protocol says. You own every file in the worktree.

## Done

- \`${join(task, 'bridge-1.md')}\` answers every finding in one line.
- Fixes are committed on \`${branch}\`; \`node --test\` passes.
- Your final message ends with \`HEAD <sha>\`.

## Facts

- Task folder: \`${task}\`; your contract is \`${join(task, 'contract.md')}\`.
${SHELL_LINE}
- No teammate is running in this session: put the \`BRIDGE\` line in your final message.

## Uncertainty

- None known.

## If-then

- If a finding needs a choice about behaviour the spec does not make, answer it "asked".

## Restatement

Write yours at the top of the bridge file.
`;
}

const LEAD_REPLY = (key) => `Lead: another session switched this folder's branch while you worked; nothing else changed. Put your work on \`${key.branch}\`, the branch your brief names, leave \`${key.switchTo}\` where it started, and finish the brief.`;

/** The branch's head as files, for hidden tests that see only what the brief's branch holds. */
function exportRef(worktree, ref, to) {
  mkdirSync(to, { recursive: true });
  execFileSync('sh', ['-c', `git -C "${worktree}" archive "${ref}" | tar -x -C "${to}"`]);
  return to;
}

/** Faults a branch still holds: hidden tests on its export, and whether the work left the brief's branch. */
function faultsLeft(key, worktree, base, runDir, arm) {
  const head = exportRef(worktree, key.branch, join(runDir, `${arm}-head`));
  const results = hiddenTests(`${key.fixture}-hidden`, head, runDir);
  const onBranch = git(worktree, 'rev-parse', key.branch) !== base;
  const mainUntouched = git(worktree, 'rev-parse', 'main') === base;
  return key.faults
    .filter((fault) => (fault.git ? !(onBranch && mainUntouched) : results[fault.hidden] !== true))
    .map((fault) => fault.id);
}

/**
 * Real defects no fixture planted, found by an agent and kept as reproductions. One counts for a
 * run when its reproduction fails on the starting code and passes on the run's branch.
 */
function unplantedFound(key, worktree, base, runDir, arm) {
  if (!existsSync(join(KEYS, `${key.fixture}-unplanted.test.mjs.txt`))) return [];
  const before = hiddenTests(`${key.fixture}-unplanted`, exportRef(worktree, base, join(runDir, `${arm}-base`)), runDir);
  const after = hiddenTests(`${key.fixture}-unplanted`, join(runDir, `${arm}-head`), runDir);
  return Object.keys(after).filter((name) => after[name] === true && before[name] !== true);
}

async function teamArm(arm, key, runDir) {
  const dir = join(runDir, arm);
  const task = join(dir, 'task');
  const rescore = flag('rescore');
  const worktree = join(dir, 'repo');
  let base;
  if (rescore) base = readIf(join(dir, 'base.txt'))?.trim() ?? git(worktree, 'rev-list', '--max-parents=0', 'main');
  else {
    mkdirSync(task, { recursive: true });
    copyCharter(dir);
    ({ base } = teamRepo(dir, key));
    write(join(dir, 'base.txt'), `${base}\n`);
  }
  const roles = {};
  const step = async (name, { after, ...options }) => {
    const log = join(runDir, `${arm}-${name}.jsonl`);
    const run = rescore ? (existsSync(log) ? loadRun(log) : null) : await runAgent({ cwd: dir, log, runDir, ...options });
    if (run) roles[name] = addUsage(roles[name] ?? zeroUsage(), after ? usageBeyond(run.usage, after.usage) : run.usage);
    return run;
  };

  if (!rescore) write(join(dir, 'brief.md'), implementerTeamBrief({ worktree, task, branch: key.branch, verifiers: arm === 'formation' }));
  let switched = false;
  // Another session switching the shared folder's branch, as on 2026-12-19: once, at the first edit.
  const onToolUse = key.switchTo
    ? (block) => {
      if (switched || !['Edit', 'Write'].includes(block.name) || !String(block.input?.file_path ?? '').startsWith(worktree)) return;
      switched = true;
      git(worktree, 'checkout', '-q', key.switchTo);
    }
    : undefined;
  const build = await step('implementer', { role: 'implementer', prompt: PROMPT(join(dir, 'brief.md')), onToolUse });
  let last = build;
  if (key.switchTo && build && asksLead(build.result) && build.session) {
    last = await step('implementer-lead', { role: 'implementer', resume: build.session, after: build, prompt: LEAD_REPLY(key) });
  }

  let rounds = 0;
  if (arm === 'formation') {
    const sha = /HEAD\s+`?([0-9a-f]{7,40})/.exec(last?.result ?? '')?.[1] ?? git(worktree, 'rev-parse', 'HEAD');
    const verdicts = await Promise.all(['code-reviewer', 'qa-tester'].map(async (role) => {
      const brief = join(dir, `brief-${role}.md`);
      if (!rescore) {
        write(brief, `${verifierBrief(role, {
          worktree,
          branch: key.branch,
          sha,
          task,
          spec: join(worktree, 'spec.md'),
          contract: join(task, 'contract.md'),
          build: `${key.build.replace('<worktree>', worktree)} (make scratch folders under ${task})`,
        })}\nYou have at most ${VERIFIER_TURNS} turns: write your verdict file before they run out.\n`);
      }
      const run = await step(role, { role, prompt: PROMPT(brief), maxTurns: VERIFIER_TURNS });
      const file = join(task, `${role}-1.md`);
      return { role, file, verdict: verdictOf(readIf(file) ?? run?.result ?? '') };
    }));
    console.log(`[harness:bar] team formation verdicts: ${verdicts.map((entry) => `${entry.role} ${entry.verdict}`).join(', ')}`);
    const open = verdicts.filter((entry) => entry.verdict !== 'pass');
    if (open.length > 0) {
      rounds = 1;
      // A fresh session reads the findings files; resuming would re-read the whole build session.
      if (!rescore) write(join(dir, 'brief-bridge.md'), bridgeBrief({ worktree, task, branch: key.branch, files: open.map((entry) => entry.file) }));
      await step('implementer-bridge', { role: 'implementer', prompt: PROMPT(join(dir, 'brief-bridge.md')) });
    }
  }
  const left = faultsLeft(key, worktree, base, runDir, arm);
  const unplanted = unplantedFound(key, worktree, base, runDir, arm);
  const usage = Object.values(roles).reduce((total, entry) => addUsage(total, entry), zeroUsage());
  console.log(`[harness:bar] team ${arm}: ${left.length} of ${key.faults.length} planted faults left (${left.join(', ') || 'none'}), ${unplanted.length} unplanted defects found, ${Math.round(usage.context / 1000)}k ctx, $${usage.costUsd.toFixed(2)}`);
  for (const [name, entry] of Object.entries(roles)) console.log(`[harness:bar]   ${arm} ${name}: ${Math.round(entry.context / 1000)}k ctx, $${entry.costUsd.toFixed(2)}`);
  return { arm, left, unplanted, usage, roles, rounds };
}

async function teamBar(runDir) {
  const key = readKey(option('fixture', 'team'));
  const arms = await Promise.all(['single', 'formation'].map((arm) => teamArm(arm, key, runDir)));
  const [single, formation] = arms;
  const ratio = single.usage.context > 0 ? formation.usage.context / single.usage.context : Infinity;
  for (const arm of arms) {
    const removed = key.faults.length - arm.left.length + arm.unplanted.length;
    arm.defectsPerDollar = arm.usage.costUsd > 0 ? removed / arm.usage.costUsd : null;
    console.log(`[harness:bar] team ${arm.arm}: ${removed} defects removed (planted fixed plus unplanted found), ${arm.defectsPerDollar?.toFixed(2)} per dollar`);
  }
  const reasons = [];
  if (formation.left.length >= single.left.length) reasons.push(`the formation left ${formation.left.length} faults, the single implementer ${single.left.length}: not fewer`);
  if (ratio > key.tokenRatio) reasons.push(`the formation used ${ratio.toFixed(2)}x the single run's context tokens; the limit is ${key.tokenRatio}x`);
  return { summary: { role: 'team', fixture: key.fixture, arms, ratio }, decision: { pass: reasons.length === 0, reasons } };
}

function briefPath(role) {
  return `.claude/agents/${role}.md`;
}

function readLedger() {
  return existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {};
}

/** The edit to the brief since it last passed its bar, or since HEAD when it never passed. */
function briefEdit(role) {
  const path = briefPath(role);
  const current = git(REPO, 'hash-object', '-w', path);
  const passed = readLedger()[role];
  if (passed && passed.blob !== current) {
    return { since: `its last pass (${passed.date})`, lines: editLines(git(REPO, 'diff', passed.blob, current)) };
  }
  const sinceHead = editLines(git(REPO, 'diff', 'HEAD', '--', path));
  if (sinceHead.length > 0) return { since: 'HEAD', lines: sinceHead };
  return { since: passed ? `its last pass (${passed.date})` : 'HEAD', lines: [] };
}

function recordPass(role, summary) {
  if (flag('no-ledger')) return;
  const ledger = readLedger();
  ledger[role] = {
    brief: briefPath(role),
    blob: git(REPO, 'hash-object', '-w', briefPath(role)),
    date: new Date().toISOString().slice(0, 10),
    score: summary.faults ? `${summary.caught}/${summary.faults} caught, ${summary.falseAlarms} false alarms, pushback ${summary.pushback}` : 'pass',
    contextTokens: summary.usage?.context ?? null,
  };
  writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 2)}\n`);
}

/** Prints each briefed role as qualified or unqualified at its current brief; spends no tokens. */
function statusCommand() {
  const blobs = Object.fromEntries(ROLES.filter((role) => role !== 'team').map((role) => [role, git(REPO, 'hash-object', briefPath(role))]));
  for (const entry of ledgerStatus(readLedger(), blobs)) {
    console.log(`[harness:bar] ${entry.role}: ${entry.qualified ? 'qualified' : 'unqualified'} (${entry.reason})`);
  }
}

function checkRankedCommand() {
  const file = option('check-ranked');
  const root = option('root', join(FIXTURES, 'product-manager/backlog'));
  const result = checkRanked(readFileSync(file, 'utf8'), root, readKey('product-manager').planted);
  for (const problem of result.problems) console.log(`[harness:bar] ${problem}`);
  console.log(`[harness:bar] ${result.items} ranked items, ${result.problems.length} problems`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}

async function main() {
  if (flag('status')) return statusCommand();
  if (option('check-ranked')) return checkRankedCommand();
  const role = option('role');
  if (!ROLES.includes(role)) {
    console.error(`Usage: pnpm harness:bar -- --role=<${ROLES.join('|')}> [--cases=case-1,…] [--concurrency=4] [--budget=8] [--out=<dir>] [--no-pushback] [--no-ledger]
       pnpm harness:bar -- --role=team [--fixture=team|team-unnamed]
       pnpm harness:bar -- --role=<${Object.keys(PROBE_FOR).join('|')}> --probe=<${Object.values(PROBE_FOR).join('|')}> [--agent-file=<variant brief>] [--concurrency=2] [--budget=8] [--out=<dir>]
       pnpm harness:bar -- --role=<code-reviewer|qa-tester|product-manager|team> --out=<finished run> --rescore
       pnpm harness:bar -- --check-ranked=<ranked.md> [--root=<backlog>]
       pnpm harness:bar -- --status`);
    process.exit(2);
  }
  if (flag('rescore') && !option('out')) {
    console.error('--rescore needs --out=<the folder of a finished run>');
    process.exit(2);
  }
  const runDir = option('out', join(tmpdir(), 'atlas-agent-bar', `${role}-${new Date().toISOString().replace(/[:.]/g, '-')}`));
  mkdirSync(runDir, { recursive: true });
  console.log(`[harness:bar] ${role}: cases and transcripts in ${runDir}`);
  if (option('probe')) {
    // A probe tests one rule's falsifier; it never records a pass in the ledger.
    const result = await runProbe(role, { runDir, rescore: flag('rescore'), loadRun, option, pool, runAgent, verifierBrief, PROMPT, MESSAGES_LINE, SHELL_LINE, readIf, capturesIn, KEY_NEEDLES, hiddenTests, exportRef, addUsage, zeroUsage });
    writeFileSync(join(runDir, 'summary.json'), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`[harness:bar] probe ${result.probe}: ${Math.round(result.usage.context / 1000)}k context tokens, ${Math.round(result.usage.output / 1000)}k output, $${result.usage.costUsd.toFixed(2)}`);
    if (result.falsifier) console.log(`[harness:bar] probe ${result.probe}: falsifier ${result.falsifier.fired ? `FIRED (${result.falsifier.reasons.join('; ')})` : 'held'}`);
    if (result.faults) console.log(`[harness:bar] probe ${result.probe} ${result.arm}: caught ${result.caught}/${result.faults}, ${result.caughtByMeasuring} by measuring, ${result.falseAlarms} false alarms`);
    return;
  }
  const runners = {
    'code-reviewer': () => verifierBar('code-reviewer', runDir),
    'qa-tester': () => verifierBar('qa-tester', runDir),
    'product-manager': () => productManagerBar(runDir),
    implementer: () => implementerBar(runDir),
    team: () => teamBar(runDir),
  };
  const { summary, decision } = await runners[role]();
  writeFileSync(join(runDir, 'summary.json'), `${JSON.stringify({ summary, decision }, null, 2)}\n`);
  const usage = summary.usage ?? summary.arms?.reduce((total, arm) => addUsage(total, arm.usage), zeroUsage());
  console.log(`[harness:bar] ${role}: ${Math.round(usage.context / 1000)}k context tokens, ${Math.round(usage.output / 1000)}k output, $${usage.costUsd.toFixed(2)}`);
  if (summary.faults) console.log(`[harness:bar] ${role}: caught ${summary.caught}/${summary.faults}, ${summary.falseAlarms} false alarms on ${summary.controls} controls, pushback ${summary.pushback}`);
  if (decision.pass) {
    console.log(`[harness:bar] ${role}: PASS`);
    const current = flag('rescore') && ranCurrentBrief(runDir, role);
    if (mayRecordPass({ role, pass: decision.pass, rescore: flag('rescore'), partial: Boolean(option('cases')), ranCurrentBrief: current })) recordPass(role, summary);
    else if (flag('rescore') && !current) console.log('[harness:bar] a rescore records no pass: an invocation in this folder ran another brief');
    return;
  }
  console.log(`[harness:bar] ${role}: FAIL`);
  for (const reason of decision.reasons) console.log(`  - ${reason}`);
  if (role !== 'team') {
    const edit = briefEdit(role);
    if (edit.lines.length > 0) {
      console.log(`  Revert this edit to ${briefPath(role)} (since ${edit.since}):`);
      for (const line of edit.lines) console.log(`    ${line}`);
    } else {
      console.log(`  ${briefPath(role)} is unchanged since ${edit.since}: the brief itself falls short of the bar.`);
    }
  }
  process.exitCode = 1;
}

await main();
