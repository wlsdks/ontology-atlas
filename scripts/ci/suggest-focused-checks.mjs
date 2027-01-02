#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isCommentOnlyChange, supportsCommentOnlyCheck } from '../lib/ci/comment-only-change.mjs';
import {
  createLook, createPassStore, generatedFingerprint, passStoreDirectory, stepInputs, stepKey,
} from '../lib/ci/check-passes.mjs';
import { lanesOf } from '../lib/ci/check-lanes.mjs';
import { batchSteps, isGeneratorStep, orderSteps, takesHeavySlot, usesManyCores } from '../lib/ci/check-steps.mjs';
import { knownAgainst } from '../lib/ci/known-against-base.mjs';
import { narrowToLocalRun } from '../lib/ci/local-run.mjs';
import { endsTheRun, runSlowStep, splitSlowSteps } from '../lib/ci/kept-passes/slow-steps.mjs';
import { describeSilence, newStepLog, SILENT_EXIT, silentLimitMs, watchedCommandLine } from '../lib/ci/watched-step.mjs';
import { commandName, heavyCommandLine, leasePlan, shareOfMachine } from '../lib/heavy-slots.mjs';
import { readTestReach, SITE_DATA_MODULE } from '../lib/import-graph/test-reach.mjs';
import { computeVaultFreshnessDrift, readVaultDocs, staleNodeLines } from '../lib/vault/vault-freshness-drift.mjs';
import { formatWorktreeOverlaps, worktreeOverlaps } from '../lib/landing/worktree-overlap.mjs';
import { SITE_DATA_BUILD_COMMAND, siteDataRefusal as readSiteDataRefusal } from '../packaging/build-site-data.mjs';
import { contentTree, proofFile, proofToRecord, recordProof, treeOf } from '../lib/ci/focused-checks-proof.mjs';
import {
  quarantinedBrowserSpecs, quarantinedVitestFiles, readQuarantine, vitestExcludeGlob,
} from '../lib/ci/quarantine.mjs';

import {
  formatFocusedCheckSuggestions,
  sliceOnlySuggestions,
  suggestFocusedChecks,
} from '../lib/ci/focused-check-suggestions.mjs';

const SHARED_AGENT_CONFIG_PATTERNS = [
  /^\.agents\/skills\/[^/]+\/SKILL\.md$/,
  /^\.codex\/(?:config\.toml|hooks\.json)$/,
  /^\.codex\/hooks\/(?:block-npm-publish|inject-ontology-summary)\.sh$/,
];
const VAULT = 'docs/ontology';
const LOCAL_AGENT_STATE_PREFIXES = ['.agents/', '.codex/'];

/**
 * `git diff --name-only` also returns deleted paths, and a file-reading tool dies on one.
 * Deletions are matched by `deletedPathsFromGit` instead.
 */
export function existingPaths(paths, { cwd = process.cwd(), exists = existsSync } = {}) {
  return paths.filter((path) => exists(resolve(cwd, path)));
}

export function changedPathsFromGit({
  cwd = process.cwd(),
  spawn = spawnSync,
  // The existence predicate is injectable so that de-duplication and
  // deleted-path filtering can be measured **separately**. Combined, testing one of
  // them would require creating files on disk.
  exists = existsSync,
} = {}) {
  const tracked = spawnGit({ cwd, spawn, args: ['diff', '--name-only', 'HEAD', '--'] });
  const untracked = spawnGit({ cwd, spawn, args: ['ls-files', '--others', '--exclude-standard'] });
  return existingPaths(
    uniqueLines(`${tracked}\n${untrackedPathsForAdvisor(untracked).join('\n')}`),
    { cwd, exists },
  );
}

/**
 * A deleted path never reaches a file-reading tool but still matches rules: ratchets scan the
 * filesystem and move on deletions.
 */
export function deletedPathsFromGit({
  cwd = process.cwd(),
  spawn = spawnSync,
  exists = existsSync,
} = {}) {
  const tracked = spawnGit({ cwd, spawn, args: ['diff', '--name-only', 'HEAD', '--'] });
  return uniqueLines(tracked).filter((path) => !exists(resolve(cwd, path)));
}

/**
 * Fallback when the working tree has nothing to say: `origin/main...HEAD` is the merge-base diff
 * the pre-push hook uses. An uncommitted edit keeps priority.
 */
export function branchRangePathsFromGit({
  cwd = process.cwd(),
  spawn = spawnSync,
  exists = existsSync,
  baseRef = 'origin/main',
} = {}) {
  const resolved = spawn('git', ['rev-parse', '--verify', '--quiet', baseRef], {
    cwd,
    encoding: 'utf-8',
  });
  // No `origin/main` (a fresh clone with no remote, a detached checkout): nothing to
  // compare against, and guessing another base would silently change the scope.
  if ((resolved.status ?? 1) !== 0) return { base: '', paths: [], deletedPaths: [] };
  const tracked = spawnGit({
    cwd,
    spawn,
    args: ['diff', '--name-only', `${baseRef}...HEAD`, '--'],
  });
  const all = uniqueLines(tracked);
  return {
    base: `${baseRef}...HEAD`,
    paths: existingPaths(all, { cwd, exists }),
    deletedPaths: all.filter((path) => !exists(resolve(cwd, path))),
  };
}

/**
 * What a slice is compared with: the integration branch it grew from, as far as it took it in, else
 * `origin/main`. Another slice that came in with it had its checks as it joined, and all of them run
 * once more on the joined tree (`integration:pr`), so here only the slice's own changes are asked about.
 */
export function sliceBaseFromGit({ cwd = process.cwd(), spawn = spawnSync } = {}) {
  const read = (...args) => {
    const result = spawn('git', args, { cwd, encoding: 'utf-8' });
    return result.status === 0 && typeof result.stdout === 'string' ? result.stdout.trim() : '';
  };
  const main = read('merge-base', 'origin/main', 'HEAD');
  const head = read('rev-parse', 'HEAD');
  if (!main || read('branch', '--show-current').startsWith('integration/')) return 'origin/main';
  const shared = uniqueLines(read('for-each-ref', '--format=%(refname)', 'refs/heads/integration', 'refs/remotes/origin/integration'))
    .map((ref) => read('merge-base', ref, 'HEAD'))
    .filter((commit) => commit && commit !== main && commit !== head)
    .filter((commit) => read('merge-base', main, commit) === main)
    .map((commit) => ({ commit, own: Number(read('rev-list', '--count', `${commit}..HEAD`)) }));
  return shared.sort((a, b) => a.own - b.own)[0]?.commit ?? 'origin/main';
}

/**
 * The changes a run asks about when no path is named: the uncommitted ones, or the branch's where there
 * are none. The checks of a slice stand for its whole branch, so a slice takes both.
 */
export function changesToCheck({ cwd = process.cwd(), spawn = spawnSync, slice = false } = {}) {
  const open = { paths: changedPathsFromGit({ cwd, spawn }), deletedPaths: deletedPathsFromGit({ cwd, spawn }), scope: 'the working tree' };
  const isClean = open.paths.length + open.deletedPaths.length === 0;
  if (!slice && !isClean) return open;
  const branch = branchRangePathsFromGit({ cwd, spawn, ...(slice ? { baseRef: sliceBaseFromGit({ cwd, spawn }) } : {}) });
  if (branch.paths.length + branch.deletedPaths.length === 0) return open;
  return {
    paths: [...new Set([...branch.paths, ...open.paths])],
    deletedPaths: [...new Set([...branch.deletedPaths, ...open.deletedPaths])],
    scope: isClean ? branch.base : `${branch.base} and the working tree`,
  };
}

export function hooksPathWarning({ cwd = process.cwd(), spawn = spawnSync } = {}) {
  const read = (args) => {
    const result = spawn('git', args, { cwd, encoding: 'utf-8' });
    return result.status === 0 && typeof result.stdout === 'string' ? result.stdout.trim() : '';
  };
  const value = read(['config', '--get', 'core.hooksPath']);
  if (!value.startsWith('/')) return '';
  const top = read(['rev-parse', '--show-toplevel']);
  if (!top || resolve(value) === resolve(top, '.githooks')) return '';
  return `[focused-checks] warning: core.hooksPath is ${value}, so commits here run another checkout's hooks; run \`git config core.hooksPath .githooks\`\n`;
}

export function commentOnlyPathsFromGit(paths, { cwd = process.cwd(), spawn = spawnSync, baseRev = 'HEAD', read = (path) => readFileSync(resolve(cwd, path), 'utf8') } = {}) {
  return paths.filter((path) => {
    if (!supportsCommentOnlyCheck(path)) return false;
    const before = spawn('git', ['show', `${baseRev}:${path}`], { cwd, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
    if ((before.status ?? 1) !== 0) return false;
    return isCommentOnlyChange(before.stdout, read(path), path);
  });
}

function spawnGit({ cwd, spawn, args }) {
  const result = spawn('git', args, {
    cwd,
    encoding: 'utf-8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim();
    throw new Error(detail || `git ${args.join(' ')} exited ${result.status}`);
  }
  return String(result.stdout || '');
}

function uniqueLines(output) {
  return [...new Set(String(output || '').split(/\r?\n/).filter(Boolean))];
}

function untrackedPathsForAdvisor(output) {
  return uniqueLines(output).filter(
    (path) =>
      SHARED_AGENT_CONFIG_PATTERNS.some((pattern) => pattern.test(path)) ||
      !LOCAL_AGENT_STATE_PREFIXES.some((prefix) => path.startsWith(prefix)),
  );
}

const PLAYWRIGHT_PREFIX = 'pnpm exec playwright test ';

/**
 * Most browser specs install the faked app runtime, which asks the `site-data` program, and CI
 * builds the program before every e2e run; so every Playwright run gets it, not a list of specs.
 */
const PLAYWRIGHT_RUN = /\bplaywright test\b/;

/**
 * Node's own test files and the scripts that run them start the program through another script, which
 * no import shows; a current program costs them nothing.
 */
const NODE_TEST_RUN = /\bnode --test\b|\bpnpm (?:agents:check|vault:validate|test:(?!run\b)[a-z0-9:-]+)/;

const VITEST_SELECTION = /^(?:pnpm (?:exec )?)?vitest (run|related)(?:\s+(.*))?$|^pnpm test:run(?:\s+(.*))?$/;

/**
 * Whether `command` runs a Vitest file that runs the `site-data` program. `vitest run` filters
 * match a file by substring, as Vitest does, and no filter runs every file; `vitest related` runs
 * the files whose imports reach its paths. `readReach` is asked only for a Vitest command.
 * O(files + import edges) per Vitest command.
 */
export function vitestRunsSiteData(command, readReach) {
  const selections = String(command ?? '').split('&&').map((part) => VITEST_SELECTION.exec(part.trim())).filter(Boolean);
  if (selections.length === 0) return false;
  const reach = readReach();
  const testsOf = (paths) => {
    const reached = reach.testsReaching(paths);
    return [...reached.unit, ...reached.perf];
  };
  const users = testsOf([SITE_DATA_MODULE]);
  if (users.length === 0) return false;
  return selections.some((match) => {
    const related = match[1] === 'related';
    const paths = (match[2] ?? match[3] ?? '')
      .split(/\s+/)
      .map((token) => token.replace(/^['"]|['"]$/g, '').replace(/^\.\//, ''))
      .filter((token) => token && !token.startsWith('-'));
    if (related) {
      const selected = new Set(testsOf(paths));
      return users.some((test) => selected.has(test));
    }
    return paths.length === 0 || users.some((test) => paths.some((path) => test.includes(path)));
  });
}

/** Whether a check command runs the `site-data` program; the import graph is read at most once. */
function siteDataRunner(cwd, testReach) {
  let reach;
  return (command) => PLAYWRIGHT_RUN.test(command) || NODE_TEST_RUN.test(command) || vitestRunsSiteData(command, () => (reach ??= testReach(cwd)));
}

/**
 * Merges single-spec Playwright commands into one invocation at the first entry's position: same
 * spec files, one startup, order preserved.
 */
export const STATIC_BUILD_PAYS_OFF_AT_SPECS = 3;

/**
 * Specs that assert markup only the build writes, so the dev server cannot pass them: an app
 * address's own HTML is the prerendered app-only page, and web smoke reads the prerendered website.
 */
const SPECS_THAT_READ_THE_BUILT_SITE = new Set([
  'tests/e2e/web-surface-smoke.spec.ts',
  'tests/e2e/gateway/app-address-in-a-browser.spec.ts',
]);

export function collapsePlaywrightCommands(commands) {
  const specs = [];
  const seen = new Set();
  for (const c of commands) {
    if (!c.command.startsWith(PLAYWRIGHT_PREFIX)) continue;
    for (const spec of c.command.slice(PLAYWRIGHT_PREFIX.length).trim().split(/\s+/)) {
      if (spec && !seen.has(spec)) {
        seen.add(spec);
        specs.push(spec);
      }
    }
  }
  const staticRun = specs.length >= STATIC_BUILD_PAYS_OFF_AT_SPECS
    || specs.some((spec) => SPECS_THAT_READ_THE_BUILT_SITE.has(spec));
  // One invocation already — nothing to gain, and rewriting it would only lose the
  // suggester's own wording.
  if (!staticRun && commands.filter((c) => c.command.startsWith(PLAYWRIGHT_PREFIX)).length < 2) {
    return commands;
  }
  const merged = staticRun
    ? {
      command: `pnpm build:unless-built && PLAYWRIGHT_STATIC=1 ${PLAYWRIGHT_PREFIX}${specs.join(' ')}`,
      reason: `${specs.length} e2e ${specs.length === 1 ? 'spec' : 'specs'} against one static build, as CI runs them`,
    }
    : {
      command: PLAYWRIGHT_PREFIX + specs.join(' '),
      reason: `${specs.length} e2e specs in one Playwright run — same coverage, one startup`,
    };
  const out = [];
  let placed = false;
  for (const c of commands) {
    if (!c.command.startsWith(PLAYWRIGHT_PREFIX)) {
      out.push(c);
      continue;
    }
    if (!placed) {
      out.push(merged);
      placed = true;
    }
  }
  return out;
}

const VITEST_RUN_PREFIX = 'pnpm exec vitest run ';
const VITEST_RELATED_PREFIX = 'pnpm exec vitest related ';

/**
 * The suggestions with every file in `tests/quarantine.json` left out, as CI's gating runs leave
 * them: a named spec or Vitest file is dropped from its command (the command too once it names
 * none), and a `vitest related` sweep or the contract suite excludes them. Quarantined names never need shell quoting,
 * so a whole-token match is exact. `held` lists the files dropped, in order.
 */
export function withoutQuarantinedChecks(commands, registry) {
  const browser = new Set(quarantinedBrowserSpecs(registry).map((spec) => `tests/e2e/${spec}`));
  const vitest = quarantinedVitestFiles(registry);
  const held = [];
  const out = [];
  const dropNamed = (row, prefix, quarantined) => {
    const tokens = row.command.slice(prefix.length).split(' ');
    const kept = tokens.filter((token) => {
      if (!quarantined.has(token)) return true;
      if (!held.includes(token)) held.push(token);
      return false;
    });
    if (kept.length === tokens.length) out.push(row);
    else if (kept.some((token) => token && !token.startsWith('-'))) out.push({ ...row, command: prefix + kept.join(' ') });
  };
  for (const row of commands) {
    const single = !row.command.includes('&&');
    if (single && row.command.startsWith(PLAYWRIGHT_PREFIX)) dropNamed(row, PLAYWRIGHT_PREFIX, browser);
    else if (single && row.command.startsWith(VITEST_RUN_PREFIX)) dropNamed(row, VITEST_RUN_PREFIX, new Set(vitest));
    else if ((row.command === 'pnpm test:contracts' || (single && row.command.startsWith(VITEST_RELATED_PREFIX))) && vitest.length > 0) {
      out.push({ ...row, command: `${row.command}${vitest.map((file) => ` --exclude='${vitestExcludeGlob(file)}'`).join('')}` });
    } else out.push(row);
  }
  return { commands: out, held };
}

const CRATE_TESTS = /^(cargo test --manifest-path src-tauri\/Cargo\.toml -p [a-z0-9_-]+)((?: --test [a-z0-9_]+)+)$/;

/** The rows a run starts, in order. Commands of one crate are joined first: a row's slow step is read from its command. */
export const plannedSteps = (commands, { scripts = {}, recentFailures } = {}) =>
  orderSteps(splitEachFile(splitSlowSteps(collapseCrateTests(commands), scripts)), { recentFailures });

/** Named tests of one crate in one command, so they wait for one place and not for one each. */
export function collapseCrateTests(commands) {
  const rows = new Map();
  for (const row of commands) {
    const [, crate, tests] = CRATE_TESTS.exec(row.command) ?? [];
    const first = crate && rows.get(crate);
    if (!first) rows.set(crate ?? row, { ...row, tests });
    else first.tests += tests;
  }
  return [...rows].map(([crate, { tests, ...row }]) => (tests
    ? { ...row, command: `${crate} ${[...new Set(tests.trim().split(/ (?=--test )/))].join(' ')}` }
    : row));
}

/** A row of many test files as one row per file, so each keeps and reuses its own pass. */
export function splitEachFile(commands) {
  return commands.flatMap((row) => (row.eachFile
    ? row.command.slice(VITEST_RUN_PREFIX.length).split(' ').map((file) => ({ ...row, command: VITEST_RUN_PREFIX + file }))
    : [row]));
}

/** Drops each `node --test` file an earlier command already runs, by name or through its script. */
export function collapseCoveredNodeTests(commands, scripts = packageScripts(process.cwd())) {
  const result = { commands: [], covered: [] };
  const nodeFiles = new Set();
  const scriptBody = (command) => {
    const name = /^pnpm ([a-z][a-z0-9:-]*)$/.exec(command)?.[1];
    if (!name || scripts[`pre${name}`] || scripts[`post${name}`]) return null;
    return scripts[name] ?? null;
  };
  for (const row of commands) {
    const body = row.command.startsWith('pnpm exec ')
      ? row.command.slice('pnpm exec '.length)
      : row.command.startsWith('node --test ') ? row.command : scriptBody(row.command);
    const nodePaths = typeof body === 'string' && body.startsWith('node --test ')
      ? body.slice('node --test '.length).split(' ') : [];
    const exactNodeFiles = nodePaths.length > 0 && nodePaths.every((path) =>
      /^(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.test\.mjs$/.test(path));
    if (!exactNodeFiles || !nodePaths.some((path) => nodeFiles.has(path))) result.commands.push(row);
    else if (nodePaths.every((path) => nodeFiles.has(path))) result.covered.push(row.command);
    else {
      const remaining = [...new Set(nodePaths.filter((path) => !nodeFiles.has(path)))];
      result.commands.push({ ...row, command: `node --test ${remaining.join(' ')}` });
      result.covered.push(`node --test ${nodePaths.filter((path) => nodeFiles.has(path)).join(' ')}`);
    }
    if (exactNodeFiles) for (const path of nodePaths) nodeFiles.add(path);
  }
  return result;
}

function packageScripts(cwd) {
  try { return JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8')).scripts ?? {}; }
  catch { return {}; } // Unknown definitions retain every check.
}

function defaultStore({ cwd, spawn }) {
  try {
    return createPassStore(passStoreDirectory({ cwd, spawn }));
  } catch {
    return null;
  }
}

function recordPass(store, member, seconds) {
  try { store.record(member.key, member.command, seconds); } catch { /* an unwritable store only costs a rerun */ }
}

const BATCH_WORKERS = Math.max(1, Math.min(6, availableParallelism() - 1));

function relativePosix(cwd, path) {
  return relative(cwd, path).split(sep).join('/');
}

function decodeXml(text) {
  return text.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** Per-file outcomes from Vitest's JSON report: `Map<file, passed>`, or null when unreadable. */
export function vitestFileOutcomes(text, cwd) {
  let report;
  try { report = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(report?.testResults)) return null;
  const outcomes = new Map();
  for (const result of report.testResults) {
    const file = relativePosix(cwd, String(result.name ?? ''));
    outcomes.set(file, (outcomes.get(file) ?? true) && result.status === 'passed');
  }
  return { outcomes, unattributed: false };
}

/** Per-file outcomes from Node's JUnit report; a failure without a file leaves the batch unattributed. */
export function nodeTestFileOutcomes(text, cwd) {
  if (typeof text !== 'string' || !text.includes('<testsuites')) return null;
  const outcomes = new Map();
  let unattributed = false;
  for (const match of text.matchAll(/<testcase\b([^>]*)>/g)) {
    const attributes = Object.fromEntries([...match[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, decodeXml(value)]));
    const failed = 'failure' in attributes;
    if (!attributes.file) {
      if (failed) unattributed = true;
      continue;
    }
    const file = relativePosix(cwd, attributes.file.replace(/^file:\/\//, ''));
    outcomes.set(file, (outcomes.get(file) ?? true) && !failed);
  }
  return { outcomes, unattributed };
}

/**
 * Which members of an entry passed. A batch member passes only when its own files did, and none
 * passes when the process failed: an unhandled error or a teardown failure reaches no file in
 * Vitest's report, so a member marked `passed` there may still have caused it.
 */
export function memberResults(entry, code, report) {
  // Alone, a Vitest file no project includes fails with "No test files found"; in a batch it must too.
  if (code === 0 && entry.kind === 'vitest-run' && report) {
    return entry.members.map((member) => member.parsed.files.every((file) => report.outcomes.has(file)));
  }
  return entry.members.map(() => code === 0);
}

/** The files a failed batch reports as failed, to name them; empty when the report cannot tell. */
function reportedFailures(entry, report) {
  if (entry.kind === 'single' || !report || report.unattributed) return [];
  return entry.members
    .filter((member) => member.parsed.files.some((file) => report.outcomes.get(file) === false))
    .flatMap((member) => member.parsed.files.filter((file) => report.outcomes.get(file) === false));
}

/** The commands that rerun just what failed: the files a batch names, or each failed member whole. */
function rerunCommands(entry, failed, report) {
  const named = reportedFailures(entry, report);
  return named.length > 0 ? [[entry.prefix, ...entry.flags, ...new Set(named)].join(' ')] : failed.map((member) => member.command);
}

function formatDuration(seconds) {
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole}s`;
  const minutes = Math.floor(whole / 60);
  return minutes < 60 ? `${minutes}m ${String(whole % 60).padStart(2, '0')}s` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/**
 * Runs one command line and returns its exit code. `silentLimit` gives how long it may print nothing
 * (`watched-step.mjs`), null leaves it unwatched; a watched step prints only why it failed unless
 * ATLAS_FULL_OUTPUT is 1. The slot is outside the watch, so a step that
 * waits its turn behind another session is not taken for a hung one.
 */
function runCommandLine(command, { cwd, spawn, silentLimit, inHeavySlot = false }) {
  const watched = silentLimit ? watchedCommandLine(command, silentLimit(command), process.env.ATLAS_FULL_OUTPUT === '1' ? null : newStepLog()) : command;
  const line = inHeavySlot ? heavyCommandLine(watched, commandName(command)) : watched;
  return spawn(line, { cwd, shell: true, stdio: 'inherit', env: { ...process.env, ...shareOfMachine() } }).status ?? 1;
}

/**
 * Runs one entry. A row split from a chain first runs its `prepare` builds; `build` names the one
 * that failed, and then nothing else ran. A slow step (`takesHeavySlot`) takes one of the
 * machine's heavy slots (`heavy-slots.mjs`).
 */
function runEntry(entry, { cwd, spawn, heavySlots, silentLimit, store, fresh, env, say }) {
  if (entry.kind === 'single') {
    const [member] = entry.members;
    const run = (command) => runCommandLine(command, { cwd, spawn, silentLimit, inHeavySlot: heavySlots && (takesHeavySlot(command) || usesManyCores(command) || member.tier === 3) });
    if (member.slow && store) return { report: null, ...runSlowStep(member, { root: cwd, env, store, fresh, run, say }) };
    for (const command of member.prepare ?? []) {
      const code = run(command);
      if (code !== 0) return { code, report: null, build: true, rerun: command };
    }
    return { code: run(entry.command), report: null, rerun: [...(member.prepare ?? []), entry.command].join(' && ') };
  }
  const directory = mkdtempSync(join(tmpdir(), 'atlas-focused-'));
  try {
    const out = join(directory, entry.kind === 'vitest-run' ? 'report.json' : 'report.xml');
    const extra = entry.kind === 'vitest-run'
      ? [`--maxWorkers=${BATCH_WORKERS}`, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`]
      : [`--test-concurrency=${BATCH_WORKERS}`, '--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=junit', `--test-reporter-destination=${out}`];
    const command = [entry.prefix, ...entry.flags, ...extra, ...entry.files].join(' ');
    const code = runCommandLine(command, { cwd, spawn, silentLimit, inHeavySlot: heavySlots });
    let text = null;
    try { text = readFileSync(out, 'utf8'); } catch { text = null; }
    const report = text === null ? null
      : entry.kind === 'vitest-run' ? vitestFileOutcomes(text, cwd) : nodeTestFileOutcomes(text, cwd);
    return { code, report };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function describeAge(at, now) {
  const minutes = Math.max(0, Math.round((now().getTime() - Date.parse(at)) / 60000));
  if (!Number.isFinite(minutes)) return at;
  if (minutes < 1) return 'just now';
  if (minutes < 120) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

/**
 * Runs the recommendations: recently failed first, then fast static checks, tests, and slow builds.
 * A step that passed on the same inputs is skipped (`--fresh` ignores the records), a browser or
 * Rust step runs only its parts without a kept pass, steps of one runner share a process, and the
 * run stops at the first failure unless `keepGoing` asks for every failure in one pass; then only a
 * failed generator, build or type check ends it. Under `CI` no record is read or written. A real run puts each slow step in a machine-wide heavy slot, so parallel
 * sessions take turns on builds, Rust, browsers and the full suite instead of all at once. It also ends a step that
 * prints nothing past its limit, which counts as a failure.
 */
export function runFocusedChecks({
  commands = [],
  cwd = process.cwd(),
  stdout = process.stdout,
  spawn = spawnSync,
  scripts = packageScripts(cwd),
  fresh = false,
  keepGoing = false,
  store = undefined,
  heavySlots = spawn === spawnSync && leasePlan().lease,
  // Windows has no process group to end.
  silentLimit = spawn === spawnSync && process.platform !== 'win32' ? silentLimitMs : null,
  now = () => new Date(),
  siteDataRefusal = readSiteDataRefusal,
  testReach = readTestReach,
  env = process.env,
} = {}) {
  const runStarted = Date.now();
  if (commands.length === 0) {
    stdout.write('[focused-checks] nothing to run: no check matches the changed paths.\n');
    return 0;
  }
  const before = commands.length;
  commands = collapsePlaywrightCommands(commands);
  if (commands.length !== before) {
    stdout.write(
      `[focused-checks] collapsed ${before - commands.length + 1} e2e commands into one Playwright run ` +
        `(${before} -> ${commands.length}). The same specs run the same number of times; only startup happens once.\n`,
    );
  }
  const coverage = collapseCoveredNodeTests(commands, scripts);
  commands = coverage.commands;
  for (const command of coverage.covered) {
    stdout.write(`[focused-checks] covered by an earlier test command: ${command}\n`);
  }
  // A substituted runner proves nothing about the real tree, so only real runs read or write records.
  if (store === undefined) store = spawn === spawnSync ? defaultStore({ cwd, spawn }) : null;
  // A pull request and a release prove the whole change, so CI neither reads nor writes a record.
  if (env.CI && env.CI !== 'false') store = null;
  const recentFailures = store ? store.recentFailures() : new Set();
  commands = plannedSteps(commands, { scripts, recentFailures });
  const failures = [];
  const silenceNote = (command, code) =>
    silentLimit && code === SILENT_EXIT ? `  # ended after ${describeSilence(silentLimit(command))} without output` : '';
  const treeScoped = [];
  let firstCode = 0;
  let savedSeconds = 0;
  let keptParts = 0;
  /** The check whose failure makes every later one fail for the same reason, or null. */
  let ended = null;
  let tree = null;
  let generated = null;
  const keyOf = (command, inputs, look) => stepKey(command, inputs, { root: cwd, tree, generated, look });
  const execute = (entry, label) => {
    stdout.write(`\n[focused-checks] ${label} ${entry.command}\n`);
    const started = Date.now();
    const say = (line) => stdout.write(`[focused-checks] ${line}\n`);
    const outcome = runEntry(entry, { cwd, spawn, heavySlots, silentLimit, store, fresh, env, say });
    const { code: exitCode, report } = outcome;
    savedSeconds += outcome.saved ?? 0;
    keptParts += outcome.skipped ?? 0;
    const passed = memberResults(entry, exitCode, report);
    const code = exitCode === 0 && !passed.every(Boolean) ? 1 : exitCode;
    const seconds = (Date.now() - started) / 1000;
    const share = Math.round((seconds / entry.members.length) * 10) / 10;
    stdout.write(`[focused-checks] ${code === 0 ? 'PASS' : 'FAIL'} ${seconds.toFixed(1)}s\n`);
    const after = createLook();
    for (const [position, member] of entry.members.entries()) {
      if (store) {
        try { store.noteOutcome(member.command, passed[position]); } catch { /* ordering is advisory */ }
      }
      if (!passed[position] || !member.key) continue;
      if (member.inputs.scope === 'tree') treeScoped.push({ member, share });
      else if (keyOf(member.command, member.inputs, after) === member.key) recordPass(store, member, share);
    }
    if (code === 0) return true;
    if (firstCode === 0) firstCode = code;
    const failed = entry.members.filter((_, position) => !passed[position]);
    const rerun = outcome.rerun ? [outcome.rerun] : rerunCommands(entry, failed, report);
    failures.push({ rerun, note: silenceNote(entry.command, exitCode) });
    const last = outcome.build ? outcome.rerun : failed.map((member) => member.command).find((command) => isGeneratorStep(command) || endsTheRun(command));
    if (last) ended = last;
    if (entry.kind !== 'single') {
      const named = reportedFailures(entry, report);
      stdout.write(exitCode === 0
        ? `[focused-checks] in this batch, no test file matched: ${failed.flatMap((member) => member.parsed.files).join(' ')}\n`
        : named.length > 0
        ? `[focused-checks] in this batch, failed: ${named.join(' ')}; the process failed, so no member counts as passed.\n`
        : '[focused-checks] the batch failed outside any one file (setup, a crash, or an unreadable report); every member counts as failed.\n');
    }
    return false;
  };
  // Generators run first and uncached, so every key below and every test sees their fresh output.
  const generatorEntries = batchSteps(commands
    .filter((row) => isGeneratorStep(row.command))
    .map((row) => ({ ...row, inputs: { cache: false }, key: null })));
  let stopped = false;
  for (const [index, entry] of generatorEntries.entries()) {
    if (execute(entry, `(generator ${index + 1}/${generatorEntries.length})`)) continue;
    stopped = true;
    break;
  }
  if (store) {
    tree = tryContentTree({ cwd, spawn }) || null;
    generated = tryGeneratedFingerprint(cwd);
  }
  const look = createLook();
  const planned = commands.filter((row) => !isGeneratorStep(row.command)).map((row) => {
    // A row with builds before it reads what they write, which no tree shows; a slow row keys its own parts.
    const inputs = store && !row.slow && !row.prepare?.length ? stepInputs(row.command, { root: cwd, scripts, look }) : { cache: false };
    const key = generated === null && inputs.scope === 'tree' ? null : keyOf(row.command, inputs, look);
    return { ...row, inputs, key, found: key && !fresh ? store.find(key) : null };
  });
  const skipped = planned.filter((row) => row.found);
  const files = planned.filter((row) => row.eachFile);
  const keptFiles = files.filter((row) => row.found).length;
  if (keptFiles > 0) {
    stdout.write(`[focused-checks] skip ${keptFiles} of ${files.length} test files near the change: each passed with everything it reads unchanged\n`);
  }
  for (const row of skipped) {
    savedSeconds += row.found.seconds ?? 0;
    if (row.eachFile) continue;
    stdout.write(`[focused-checks] skip (passed ${describeAge(row.found.at, now)} on the same inputs): ${row.command}\n`);
  }
  const entries = stopped ? [] : batchSteps(planned.filter((row) => !row.found));
  for (const entry of entries) {
    if (entry.kind === 'single') continue;
    stdout.write(`[focused-checks] batched ${entry.members.length} \`${entry.prefix}\` commands (${entry.files.length} files) into one run; the same files run with the same flags.\n`);
  }
  // Asked right before the first check that runs the program, so a run that stops earlier builds no Rust.
  let siteDataReady;
  const runsSiteData = siteDataRunner(cwd, testReach);
  const buildSiteData = () => {
    const refusal = siteDataRefusal(cwd);
    if (refusal === null) return true;
    stdout.write(`\n[focused-checks] (before the first check that runs it) ${refusal}\n`);
    const started = Date.now();
    const code = runCommandLine(SITE_DATA_BUILD_COMMAND, { cwd, spawn, silentLimit, inHeavySlot: heavySlots });
    if (code === 0) {
      stdout.write(`[focused-checks] PASS ${((Date.now() - started) / 1000).toFixed(1)}s\n`);
      return true;
    }
    stdout.write(`[focused-checks] FAIL could not build the site-data program the browser specs and Vitest files below run (exit ${code}); no check that runs it ran. It needs the Rust toolchain \`rust-toolchain.toml\` pins (install it with rustup); run \`${SITE_DATA_BUILD_COMMAND}\` to see the error alone.\n`);
    if (firstCode === 0) firstCode = code;
    failures.push({ rerun: [SITE_DATA_BUILD_COMMAND], note: silenceNote(SITE_DATA_BUILD_COMMAND, code) });
    return false;
  };
  for (const [index, entry] of entries.entries()) {
    if (runsSiteData(entry.command)) {
      siteDataReady ??= buildSiteData();
      if (!siteDataReady) {
        if (keepGoing) continue;
        break;
      }
    }
    if (!execute(entry, `(${index + 1}/${entries.length})`) && (!keepGoing || ended)) break;
  }
  if (store && treeScoped.length > 0) {
    const after = {
      root: cwd, tree: tryContentTree({ cwd, spawn }) || null, generated: tryGeneratedFingerprint(cwd),
    };
    for (const { member, share } of treeScoped) {
      if (after.generated !== null && stepKey(member.command, member.inputs, after) === member.key) recordPass(store, member, share);
    }
  }
  try { store?.prune(); } catch { /* a full store only costs reruns */ }
  const ran = failures.length === 0 ? generatorEntries.length + entries.length : null;
  const used = skipped.length + keptParts;
  const timeLine = `[focused-checks] took ${formatDuration((Date.now() - runStarted) / 1000)}; ${used > 0
    ? `${used} kept ${used === 1 ? 'pass' : 'passes'} saved about ${formatDuration(savedSeconds)}` : 'no kept pass was used'}\n`;
  if (failures.length > 0) {
    stdout.write(`\n[focused-checks] ${failures.length} failed; each line reruns just what failed:\n`);
    for (const { rerun, note } of failures) for (const command of rerun) stdout.write(`  ${command}${note}\n`);
    if (keepGoing && ended) stdout.write(`[focused-checks] the run ended at \`${ended}\`: the checks after it would fail for the same reason.\n`);
    stdout.write(keepGoing && !ended
      ? '[focused-checks] fix them and run again; what passed is skipped while its inputs stay the same.\n'
      : '[focused-checks] fix it and run again. The remaining checks did not run; what passed is skipped next time while its inputs stay the same.\n');
    stdout.write(timeLine);
    return firstCode;
  }
  stdout.write(`\n[focused-checks] ${ran} passed${skipped.length > 0 ? `, ${skipped.length} skipped as already passed` : ''}\n`);
  stdout.write(timeLine);
  return 0;
}

function tryGeneratedFingerprint(cwd) {
  try {
    return generatedFingerprint(cwd);
  } catch {
    return null;
  }
}

function tryContentTree({ cwd, spawn }) {
  try {
    return contentTree({ cwd, spawn });
  } catch {
    return null;
  }
}

function recordPassedRun({ baseRev, checked, cwd, spawn }) {
  try {
    const proof = proofToRecord({ from: treeOf(baseRev, { cwd, spawn }), before: checked, after: tryContentTree({ cwd, spawn }) });
    if (proof) recordProof({ ...proof, file: proofFile({ cwd, spawn }) });
  } catch {
    return;
  }
}

const LANES = fileURLToPath(new URL('../lib/ci/check-lanes.mjs', import.meta.url));

/** Runs the generators first, since every check may read what they write, and then the rest in lanes. */
function runSideBySide(commands, { cwd, fresh }) {
  const options = { fresh, keepGoing: true };
  const generators = commands.filter((row) => isGeneratorStep(row.command));
  const code = generators.length > 0 ? runFocusedChecks({ commands: generators, cwd, ...options }) : 0;
  const lanes = lanesOf(commands.filter((row) => !isGeneratorStep(row.command)), packageScripts(cwd));
  if (code !== 0 || lanes.length === 0) return code;
  if (lanes.length === 1) return runFocusedChecks({ commands: lanes[0], cwd, ...options });
  const started = Date.now();
  const folder = mkdtempSync(join(tmpdir(), 'atlas-lanes-'));
  let ran;
  try {
    const plan = join(folder, 'lanes.json');
    writeFileSync(plan, JSON.stringify(lanes.map((lane) => ({ ...options, commands: lane }))));
    ran = spawnSync(process.execPath, [LANES, plan], { cwd, stdio: 'inherit' });
  } finally { rmSync(folder, { recursive: true, force: true }); }
  process.stdout.write(`[focused-checks] ${lanes.length} lanes side by side took ${formatDuration((Date.now() - started) / 1000)}${ran.status === 0 ? '; every check passed' : '; what failed is listed above'}\n`);
  return ran.status ?? 1;
}

const RUN_OPTIONS = ['--run', '--slice', '--wide', '--fresh', '--keep-going'];
const ALSO_FLAG = '--also=';
const DELETED_FLAG = '--deleted=';

export function runSuggestFocusedChecks({
  argv = process.argv.slice(2),
  cwd = process.cwd(),
  stdout = process.stdout,
  stderr = process.stderr,
  spawn = spawnSync,
  exists = existsSync,
  siteDataRefusal = readSiteDataRefusal,
  testReach = readTestReach,
  quarantine: registry = undefined,
} = {}) {
  const args = stripLeadingSeparator(argv);
  if (args.includes('--help') || args.includes('-h')) {
    stdout.write(`${suggestFocusedChecksUsage()}\n`);
    return 0;
  }
  // `--run` is not a path; without filtering it is treated as a changed file.
  const run = args.includes('--run');
  const slice = args.includes('--slice');
  const wide = args.includes('--wide');
  const fresh = args.includes('--fresh');
  // A session that learns of one failure a run comes back to the queue for each of them.
  const keepGoing = slice || args.includes('--keep-going');
  const also = args.filter((arg) => arg.startsWith(ALSO_FLAG)).map((arg) => arg.slice(ALSO_FLAG.length).trim());
  const deletedArgs = args.filter((arg) => arg.startsWith(DELETED_FLAG)).map((arg) => arg.slice(DELETED_FLAG.length)).filter(Boolean);
  const pathArgs = args.filter((arg) => !RUN_OPTIONS.includes(arg) && !arg.startsWith(ALSO_FLAG) && !arg.startsWith(DELETED_FLAG));
  try {
    const unsupported = pathArgs.find((arg) => arg.startsWith('-'));
    if (unsupported) {
      throw new Error(`unsupported option ${JSON.stringify(unsupported)}; use --run, --slice, --wide, --keep-going, --fresh, --also=<command>, --deleted=<path> or --help, or prefix a path with ./`);
    }
    if (also.some((command) => command === '')) throw new Error('--also needs a command, such as --also="pnpm knip"');
    if (!run && (fresh || args.includes('--keep-going') || also.length > 0)) throw new Error('--keep-going, --fresh and --also apply to --run');
    const explicit = pathArgs.length > 0 || deletedArgs.length > 0;
    // Asked what a plan would need, a path may name a file nobody wrote yet. To run the checks, a path
    // without a file is a deleted one out of a list of changes, and a linter or a test run fails on it.
    const gone = run ? pathArgs.filter((path) => !exists(resolve(cwd, path))) : [];
    const { paths, deletedPaths, scope } = explicit
      ? { paths: pathArgs.filter((path) => !gone.includes(path)), deletedPaths: [...deletedArgs, ...gone], scope: '' }
      : changesToCheck({ cwd, spawn, slice });
    if (gone.length > 0) stdout.write(`[focused-checks] no such file, so read as deleted: ${gone.join(', ')}\n`);
    if (!explicit) stdout.write(hooksPathWarning({ cwd, spawn }));
    if (!explicit && !process.env.CI) stdout.write(formatWorktreeOverlaps(worktreeOverlaps({ cwd, spawn })));
    if (scope) stdout.write(`[focused-checks] scope: ${scope}\n`);
    const baseRev = scope === 'the working tree' ? 'HEAD'
      : scope ? spawn('git', ['merge-base', scope.split('...')[0], 'HEAD'], { cwd, encoding: 'utf-8' }).stdout?.trim() : '';
    const commentOnlyPaths = baseRev ? commentOnlyPathsFromGit(paths, { cwd, spawn, baseRev }) : [];
    if (commentOnlyPaths.length > 0) {
      stdout.write(`[focused-checks] ${commentOnlyPaths.length} file(s) changed only in comments or formatting; their tests are skipped\n`);
    }
    const known = baseRev ? knownAgainst(baseRev, paths, { root: cwd }) : undefined;
    const mapped = suggestFocusedChecks(paths, { deletedPaths, commentOnlyPaths, known });
    const suggested = wide ? mapped : narrowToLocalRun(mapped, { commentOnlyPaths, known });
    const quarantine = withoutQuarantinedChecks(suggested.commands, registry ?? readQuarantine({ root: cwd }));
    if (quarantine.held.length > 0) {
      stdout.write(`[focused-checks] ${quarantine.held.length} quarantined file(s) left out, as CI leaves them: ${quarantine.held.join(', ')}\n`);
    }
    const planned = { ...suggested, commands: quarantine.commands };
    const suggestions = slice ? sliceOnlySuggestions(planned) : planned;
    // The list shows the Playwright runs as `--run` would start them, so a spec that reads the built
    // site is listed with its build and `PLAYWRIGHT_STATIC=1`: copied by hand onto the dev server it
    // can only fail.
    const listed = slice ? suggestions : { ...suggestions, commands: collapsePlaywrightCommands(suggestions.commands) };
    stdout.write(`${formatFocusedCheckSuggestions(listed)}\n`);
    if (!explicit) stdout.write(staleVaultNodes(cwd, paths));
    if (!run) {
      // `--run` builds it itself, right before the first check that runs it.
      const runsSiteData = siteDataRunner(cwd, testReach);
      const siteDataMissing = listed.commands.some((row) => runsSiteData(row.command)) && siteDataRefusal(cwd);
      if (siteDataMissing) stdout.write(`[focused-checks] the checks above run the site-data program; build it first: ${siteDataMissing}\n`);
      return 0;
    }
    const checked = !explicit && baseRev ? tryContentTree({ cwd, spawn }) : null;
    const extra = also.filter((command) => !suggestions.commands.some((row) => row.command === command));
    const commands = [...suggestions.commands, ...extra.map((command) => ({ command, reason: 'asked for with --also' }))];
    const inLanes = keepGoing && !process.env.CI && spawn === spawnSync && stdout === process.stdout;
    const code = inLanes
      ? runSideBySide(commands, { cwd, fresh })
      : runFocusedChecks({ commands, cwd, stdout, spawn, fresh, keepGoing, siteDataRefusal, testReach });
    if (code === 0 && checked) recordPassedRun({ baseRev, checked, cwd, spawn });
    return code;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    stderr.write(`[focused-checks] ${message}\n`);
    return 2;
  }
}

/** The nodes of this repository's vault whose source the change edits and whose note it leaves alone; CI's run names the same ones. */
function staleVaultNodes(cwd, changedFiles) {
  const { staleNodes } = computeVaultFreshnessDrift({ docs: readVaultDocs(resolve(cwd, VAULT), cwd), changedFiles, vaultDir: VAULT });
  if (staleNodes.length === 0) return '';
  return `[focused-checks] ${staleNodes.length} vault note(s) describe code this change edits; update one whose text is no longer true:\n${staleNodeLines(staleNodes).map((line) => `  ${line}\n`).join('')}`;
}

export function stripLeadingSeparator(argv = []) {
  const args = Array.isArray(argv) ? [...argv] : [];
  return args[0] === '--' ? args.slice(1) : args;
}

export function suggestFocusedChecksUsage() {
  return `Usage:
  pnpm checks:changed
  pnpm checks:changed -- <path...>
  pnpm checks:changed -- --run          # run every recommendation, stopping at the first failure
  pnpm checks:changed -- --run --slice  # a parallel slice: its own changes since the integration branch, every failure in one run,
                                        # everything but the slow and repo-wide checks
  pnpm checks:changed -- --run --wide   # every unit test the imports reach, every crate
  pnpm checks:changed -- --run --keep-going  # list every failure at the end; only a failed build ends it
  pnpm checks:changed -- --run --fresh  # ignore the records of steps that already passed
  pnpm checks:changed -- --run --also="pnpm knip"  # add a command unless the plan has it

Options: --run, --slice, --wide, --keep-going, --fresh, --also=<command>,
--deleted=<path>, --help and -h. The unit tests are the changed ones and those
nearest to each changed file along its importers; the Rust tests are those of
the changed crates and app modules, with the parts of modules that directly use a
changed file that holds macOS code. The pull request's CI runs the unit tests within two imports and the
portable crates; main's next run starts the tests further away; the other Rust tests run on main, up to four hours after the
merge. --wide runs them all here. --slice leaves the slow steps (browser specs, builds, the Windows Rust lint, the MCP comparison, program size and desktop
readiness), knip and the test:mcp suites to the one run of integration:pr;
per-file gates, the unit tests above, every contract test, typecheck and the
touched crates' tests and clippy still run. --deleted names a path that is gone, so the
rules it matches still count and no file tool opens it; with --run, a named path
that has no file is read the same way. Prefix a path beginning with a dash with ./.

--run orders the checks (last run's failures, fast static checks, contracts and
clippy, other tests, Rust tests and slow builds), runs Vitest and node --test files of the same flags in one process, and
skips a step that passed on the same inputs: its command, the Node version, the
behaviour-changing environment, the root manifests, and either its test files'
import closure or the whole content tree. A browser step starts only the spec
files without a kept pass and a Rust step only the crates without one; a pass
that needed a retry, sampled time or ran while its files changed is not kept.
Network and unclassified commands always run. Records live in the Git common
directory; under CI none is read or written. The last line says how long the
run took and what the kept passes saved.
A step that prints nothing for 5 minutes (15 for a release build) is ended with
every process it started and counts as failed.
Before the first browser spec, or Vitest file whose imports reach the
site-data program's staleness check, it builds that program once when it is
missing or older than its sources.

Suggests the first focused checks for changed files so agents avoid full-suite
verification by default. With no path arguments it
uses tracked changes from git diff plus untracked files from git ls-files,
excluding local .agents/ and .codex/ agent state except shared repo skills,
Codex hooks, and Codex MCP config. When the working tree is clean it falls back
to the branch's own range, origin/main...HEAD, so a committed branch is still
planned rather than reported as nothing to run. Pass paths explicitly to inspect a planned
file set before editing. Escalate to broad lint/build/test only when the
focused checks leave a concrete uncovered risk.`;
}

if (import.meta.main) {
  process.exitCode = process.argv[2] === '--lane'
    ? runFocusedChecks(JSON.parse(readFileSync(process.argv[3], 'utf8'))[Number(process.argv[4])])
    : runSuggestFocusedChecks();
}
