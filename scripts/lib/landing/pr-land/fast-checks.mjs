/**
 * The checks that take seconds, run on the trial merge before a landing spends a CI run or a train
 * on it: `pnpm knip`, and of CI's plan for the change the checks that only read files and the
 * `node --test` lanes. Only a check that fails
 * twice on the trial merge and passes on `main` refuses; whatever keeps a check from giving a
 * verdict (no packages, no time, `main` red on it too) lets the landing go on to CI.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { decodePlan } from '../../../ci/classify-change.mjs';
import { makeGit } from '../../../landing/bundle-branches.mjs';
import { MATERIALIZERS } from '../../../prepare-worktree.mjs';
import { createPassStore, passStoreDirectory } from '../../ci/check-passes.mjs';
import { runPool } from './command-pool.mjs';
import { NO_HOOKS, trialTree, withTrialMerge } from './trial-merge.mjs';

const BUDGET_MS = 45_000;
const JOBS = 3;
const SHOWN_LINES = 20;
const short = (sha) => String(sha).slice(0, 9);

/**
 * CI judges on Linux, where an exception limited to other systems does not count, so knip's result
 * is judged as Linux here too: train #4879 went red on one a Mac could not see.
 */
const AS_LINUX = 'data:text/javascript,Object.defineProperty(process,"platform",{value:"linux"})';
const KNIP = { name: 'pnpm knip', run: `node --import '${AS_LINUX}' scripts/quality/dead-code/check.mjs`, analyzerFailed: 2 };

const SETUP = [
  ['pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts']],
  ...MATERIALIZERS.map((script) => ['node', [script]]),
];

const NODE_TEST_STEP = /^(?:pnpm exec )?node (?:--[\w.=-]+ )*--test /;
/**
 * The folders whose checks only read the checkout: records, documents, languages, colours, messages.
 * 8 of 13 red `Types · Lint · Docs` jobs from 2026-12-22 to 23 were one of these, under a second each.
 */
const FILE_CHECK_STEP = /^node (?!--test )(?:--[\w.=-]+ )*(?:scripts\/(?:records|docs|quality|design|i18n)|\.agents)\/[\w./-]+\.mjs(?: |$)/;
/** 10 to 28 s each on an 18-core Mac (2026-12-22): beside knip they would spend the whole budget. */
const SLOW_LANES = /^pnpm test:(?:claude:hooks|pr:land|harness:bar|desktop:check)$|\/prepush\.test\.mjs/;
/** These start the Rust `site-data` program, which the trial merge does not have. */
const PROGRAM_LANES = /^pnpm (?:agents:check|test:(?:benchmark|vault:validate|vault:audit))$|\/perf-graph\.test\.mjs/;

/** The steps a command runs, a package script read through to its own. */
function steps(command, scripts) {
  return command.split('&&').flatMap((part) => {
    const step = part.trim();
    const [, name, args = ''] = /^pnpm ([\w:.-]+)( -- .+)?$/.exec(step) ?? [];
    return scripts[name] ? steps(`${scripts[name]}${args}`, scripts) : [step];
  });
}

/**
 * The planned gates that only read files or run Node's own tests: no linter, compiler, browser or
 * script that builds. Those that only read come first, so a spent budget leaves out a test instead.
 */
export function fastGates(commands, scripts) {
  const readsOnly = (command) => steps(command, scripts).every((step) => FILE_CHECK_STEP.test(step));
  const fast = commands.filter((command) => !SLOW_LANES.test(command) && !PROGRAM_LANES.test(command)
    && steps(command, scripts).every((step) => FILE_CHECK_STEP.test(step) || NODE_TEST_STEP.test(step)));
  return [...fast.filter(readsOnly), ...fast.filter((command) => !readsOnly(command))];
}

/** What CI's own planner in `worktree` selects for its difference from `main`. */
function plannedGates({ worktree, scratch, main, env }) {
  const output = join(scratch, 'plan');
  const run = spawnSync('node', ['scripts/ci/classify-change.mjs', `--base=${main}`, '--event=pull_request'], {
    cwd: worktree, encoding: 'utf8', env: { ...env, GITHUB_OUTPUT: output },
  });
  if (run.status !== 0) throw new Error(`CI's plan could not be read (exit ${run.status})`);
  const { scripts = {} } = JSON.parse(readFileSync(join(worktree, 'package.json'), 'utf8'));
  const { commands } = decodePlan(/^plan=(.*)$/m.exec(readFileSync(output, 'utf8'))?.[1]).lanes.gates;
  // The lane runner adds this one to every pull request's plan (`run-ci-lane.mjs`).
  return fastGates([`pnpm decisions:check -- --base=${main}`, ...commands.filter((command) => command !== 'pnpm decisions:check')], scripts);
}

/**
 * The environment of the checks: nothing of this lander's own, `main` as what a check of added lines
 * compares with, and a `cargo` that refuses, so no test can start a Rust build.
 */
function checkEnvironment(scratch, main) {
  const bin = join(scratch, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'cargo'), '#!/bin/sh\necho "the fast checks build no Rust" >&2\nexit 1\n', { mode: 0o755 });
  const { NODE_TEST_CONTEXT: _context, CI: _ci, ATLAS_PR_LAND_CONDUCTOR: _conductor, ATLAS_MAIN_COPY_RUNNING: _copy, ...env } = process.env;
  return { ...env, DECISION_BASE_REF: main, PATH: `${bin}${delimiter}${env.PATH ?? ''}` };
}

/**
 * `{ state, seconds, commands, unfinished, onMain, failures, detail }`. `passed` ran, `reused` holds a
 * pass on the same tree and `main`, `failed` names each check in `failures`, `skipped` says in
 * `detail` why nothing was judged. `accepted` names checks to leave out; `setup`, `plan` and `knip`
 * stand in for tests.
 */
export function runFastChecks({ repo, main, head, accepted = [], onExit, setup = SETUP, plan = plannedGates, knip = KNIP, budgetMs = BUDGET_MS }) {
  const started = Date.now();
  const end = (state, rest = {}) => ({ state, seconds: Math.round((Date.now() - started) / 1000), commands: [], unfinished: [], onMain: [], failures: [], detail: '', ...rest });
  const skipped = (detail) => end('skipped', { detail });
  try {
    const tree = trialTree({ repo, main, head });
    if (!tree) return skipped('the head does not merge cleanly onto main');
    const store = createPassStore(passStoreDirectory({ cwd: repo }));
    const key = createHash('sha256').update(['pr:land fast checks', FILE_CHECK_STEP.source, main, tree, process.version].join('\0')).digest('hex');
    if (store?.find(key)) return end('reused');
    return withTrialMerge({ repo, main, head, onExit, hooks: false, failed: skipped }, ({ worktree, scratch }) => {
      const env = checkEnvironment(scratch, main);
      const prepare = (deadline) => {
        for (const [program, args] of setup) {
          const run = spawnSync(program, args, { cwd: worktree, encoding: 'utf8', env, timeout: Math.max(1, deadline - Date.now()) });
          if (run.status !== 0) throw new Error(`${[program, ...args.slice(0, 1)].join(' ')}: ${run.error?.message ?? run.signal ?? `exit ${run.status}`}`);
        }
      };
      const judge = (checks, deadline) => {
        const results = runPool(checks.map((check) => check.run), { cwd: worktree, env, budgetMs: deadline - Date.now(), jobs: JOBS });
        return checks.map((check, index) => ({
          ...check, ...results[index], state: check.analyzerFailed === results[index].code ? 'unfinished' : results[index].state,
        }));
      };
      const named = (state, results) => results.filter((check) => check.state === state);
      const names = (checks) => checks.map((check) => check.name);

      const deadline = started + budgetMs;
      prepare(deadline);
      const checks = [knip, ...plan({ worktree, scratch, main, env }).map((command) => ({ name: command, run: command }))]
        .filter((check) => !accepted.includes(check.name));
      const first = judge(checks, deadline);
      const report = { commands: names(first), unfinished: names(named('unfinished', first)) };
      let failing = named('failed', first);
      if (failing.length > 0) failing = named('failed', judge(failing, Date.now() + budgetMs));
      if (failing.length === 0) {
        if (report.unfinished.length === 0 && accepted.length === 0) store?.record(key, 'pr:land fast checks', (Date.now() - started) / 1000);
        return end('passed', report);
      }
      const mainDeadline = Date.now() + budgetMs;
      if (makeGit(worktree).try(...NO_HOOKS, 'checkout', '--detach', '--quiet', main).status !== 0) throw new Error('main could not be checked out to compare with');
      prepare(mainDeadline);
      const passing = names(named('passed', judge(failing, mainDeadline)));
      const failures = failing.filter((check) => passing.includes(check.name))
        .map(({ name, output }) => ({ name, lines: output.trim().split('\n').slice(-SHOWN_LINES) }));
      const onMain = names(failing).filter((name) => !passing.includes(name));
      return end(failures.length > 0 ? 'failed' : 'passed', { ...report, onMain, failures });
    });
  } catch (error) {
    return skipped(error.message);
  }
}

/** Whether the fast checks refuse `pr`, said to its author either way. Touches neither the queue nor a lock. */
export function refusedByFastChecks({ pr, deps, args }) {
  const { log, error, git } = deps;
  let result;
  try {
    const main = git.fetch(['main', pr.headRefName]) ? git.revParse('origin/main') : null;
    if (!main) throw new Error('origin/main could not be read');
    log(`fast checks: knip, and the file checks and node tests CI plans, on the trial merge ${short(main)}+${short(pr.headRefOid)}`);
    result = deps.fastChecks({ main, head: pr.headRefOid, accepted: args.allowFailing, onExit: deps.onExit });
  } catch (cause) {
    result = { state: 'skipped', detail: cause.message, seconds: 0 };
  }
  if (result.state === 'skipped' || result.state === 'reused') {
    log(result.state === 'reused' ? 'fast checks: already passed on this tree'
      : `fast checks gave no verdict (${result.detail}) after ${result.seconds} s; going on without them`);
    return false;
  }
  if (result.unfinished.length > 0) log(`fast checks: no verdict on ${result.unfinished.join(', ')}; left to CI`);
  if (result.onMain.length > 0) log(`fast checks: ${result.onMain.join(', ')} gave no pass on main either, so it does not hold this pull request`);
  if (result.state === 'passed') {
    log(`fast checks: ${result.commands.length} run in ${result.seconds} s, none refuses`);
    return false;
  }
  error(`PR #${pr.number} fails a fast check that passes on main (${result.seconds} s); no train opened, no CI run fired, nothing queued:`);
  for (const { name, lines } of result.failures) {
    error(`  $ ${name}`);
    for (const line of lines) error(`    ${line}`);
  }
  error(`  Fix it, push, then \`pnpm pr:land ${pr.number}\` again. \`--allow-failing="${result.failures[0].name}"\` leaves that check out.`);
  return true;
}
