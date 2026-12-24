/**
 * The tests a head behind `main` shares with `main`, run on the trial-merged tree.
 *
 * Two disjoint changes can still break each other through a file one imports and the other
 * changed. Every contract test runs, since a contract reads the tree from disk, and the unit and
 * `node --test` files the import graph says reach both sides, in a detached worktree of the trial
 * merge, removed afterwards. Vitest strips
 * types, so when a changed TypeScript file on one side imports a file the other side changed, the
 * type check runs there too.
 */

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

import { createTestReach, importClosure } from '../../import-graph/test-reach.mjs';
import { makeGit } from '../../../landing/bundle-branches.mjs';
import { MATERIALIZERS } from '../../../prepare-worktree.mjs';
import { SITE_DATA_BUILD_COMMAND, siteDataInputsDigest, siteDataProgramPath, siteDataRefusal } from '../../../packaging/build-site-data.mjs';
import { withTrialMerge, withWorktree } from './trial-merge.mjs';

const NODE_TEST = /\.test\.mjs$/;
const RUN_TIMEOUT_MS = 20 * 60_000;
const TYPED = /\.[cm]?tsx?$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const CODE = /\.[cm]?[jt]sx?$/;
const SPECIFIER = /(['"])((?:\.{1,2}\/|@\/)[^'"\s$]*)\1/g;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*).*$/gm;
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.mjs', '.js', '.cjs', '.jsx', '.json'];
/**
 * `pnpm typecheck` is `tsc -b` over these projects. Each runs on its own with `--incremental false`:
 * their build info lives in `node_modules/.cache`, which here is the lander checkout's.
 */
const TYPECHECK = ['tsconfig.app.json', 'tsconfig.node.json', 'tsconfig.test.json']
  .map((project) => ['pnpm', ['exec', 'tsc', '-p', project, '--incremental', 'false']]);
/** The trial merge's own packages, when it locks others than the checkout has. */
const INSTALL = ['pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts']];
/** Every contract test, as every change runs them. */
const CONTRACTS = [['pnpm', ['exec', 'vitest', 'run', 'tests/contract']]];

/**
 * The unit and node test files that reach both sides. `reach` is `createTestReach` on the merged tree;
 * `nodeTests` pairs each `*.test.mjs` file with its import closure there.
 */
export function sharedTestPlan({ reach, nodeTests, prFiles, mainFiles }) {
  const pr = reach.testsReaching(prFiles);
  const main = reach.testsReaching(mainFiles);
  const both = (left, right) => left.filter((path) => right.includes(path));
  const unit = both(pr.unit, main.unit).sort();
  const prSet = new Set(prFiles);
  const mainSet = new Set(mainFiles);
  const node = nodeTests
    .filter(([, closure]) => [...closure].some((path) => prSet.has(path)) && [...closure].some((path) => mainSet.has(path)))
    .map(([file]) => file)
    .sort();
  return { unit, node };
}

function tsconfigAliases(root) {
  let paths = {};
  try {
    paths = JSON.parse(readFileSync(join(root, 'tsconfig.base.json'), 'utf8')).compilerOptions?.paths ?? {};
  } catch {
    return [];
  }
  return Object.entries(paths)
    .filter(([pattern, [target] = []]) => pattern.endsWith('/*') && target?.endsWith('/*'))
    .map(([pattern, [target]]) => [pattern.slice(0, -1), posix.normalize(target.slice(0, -1))])
    .sort((a, b) => b[0].length - a[0].length);
}

/**
 * Every file `files` import, transitively, through relative and `@/` imports, themselves included.
 * An import that resolves to no file adds every path it could name, so a file the other side
 * deleted is still reached. O(source bytes of the closure).
 */
function typedClosure(files, root) {
  const aliases = tsconfigAliases(root);
  const isFile = (path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true;
  const reached = new Set(files);
  const queue = files.filter(isFile);
  while (queue.length > 0) {
    const from = queue.pop();
    if (!CODE.test(from)) continue;
    const source = readFileSync(join(root, from), 'utf8').replace(COMMENT_LINE, (comment) => ' '.repeat(comment.length));
    for (const match of source.matchAll(SPECIFIER)) {
      const path = match[2].replace(/[?#].*$/, '');
      const alias = path.startsWith('@/') ? aliases.find(([prefix]) => path.startsWith(prefix)) : null;
      if (path.startsWith('@/') && !alias) continue;
      const base = alias ? posix.join(alias[1], path.slice(alias[0].length)) : posix.join(posix.dirname(from), path);
      if (base.startsWith('../') || base.includes('node_modules/')) continue;
      const twins = /\.[cm]?js$/.test(base) ? ['.ts', '.tsx'].map((extension) => base.replace(/\.[cm]?js$/, extension)) : [];
      const candidates = [base, ...EXTENSIONS.map((extension) => `${base}${extension}`), ...twins, ...EXTENSIONS.map((extension) => posix.join(base, `index${extension}`))];
      const target = candidates.find(isFile);
      if (!target) for (const candidate of candidates) reached.add(candidate);
      else if (!reached.has(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  return reached;
}

/**
 * Why the type check must run on the merged tree at `root`, or `null`: a changed TypeScript file
 * on one side imports, at any depth, a file the other side changed, or one side changed a
 * declaration file and the other any TypeScript.
 */
function typecheckReason({ root, prFiles, mainFiles }) {
  const sides = [[prFiles, mainFiles, 'its', "main's"], [mainFiles, prFiles, "main's", 'its']];
  for (const [from, to, fromName, toName] of sides) {
    const typed = from.filter((path) => TYPED.test(path));
    const declaration = typed.find((path) => DECLARATION.test(path));
    if (declaration && to.some((path) => TYPED.test(path))) return `${fromName} ${declaration} declares types ${toName} TypeScript may use`;
    if (typed.length === 0) continue;
    const reached = typedClosure(typed, root);
    const hit = to.find((path) => reached.has(path));
    if (hit) return `${fromName} TypeScript imports ${toName} ${hit}`;
  }
  return null;
}

/**
 * The commands that run a plan, as `[program, args]`, in order. `contractCommands` and
 * `typecheckCommands` stand in for those two runs.
 */
export function sharedTestCommands({ unit, node, typecheck = false }, { contractCommands = CONTRACTS, typecheckCommands = TYPECHECK } = {}) {
  const commands = [...contractCommands];
  if (unit.length > 0) commands.push(['pnpm', ['exec', 'vitest', 'run', ...unit]]);
  if (node.length > 0) commands.push(['node', ['--test', ...node]]);
  if (typecheck) commands.push(...typecheckCommands);
  return commands;
}

/**
 * Give the trial worktree the `site-data` program its contracts ask: the checkout's own when both
 * build the same one, else one built there. Returns the build command to run first, or `null`. The
 * MCP program needs nothing here: the contracts' setup takes this clone's build of the same sources
 * or builds it.
 */
function siteDataBuild({ repo, worktree }) {
  const script = SITE_DATA_BUILD_COMMAND.split(' ')[1];
  if (!existsSync(join(worktree, script))) return null;
  if (siteDataRefusal(repo) !== null || siteDataInputsDigest(repo) !== siteDataInputsDigest(worktree)) return ['node', [script]];
  const target = siteDataProgramPath(worktree);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(siteDataProgramPath(repo), target);
  return null;
}

/** What `worktree` needs before a test runs: the vault data and composed messages Git does not keep, and `site-data`. */
function setupCommands({ repo, worktree }) {
  const build = siteDataBuild({ repo, worktree });
  return [...(build ? [build] : []), ...MATERIALIZERS.filter((script) => existsSync(join(worktree, script))).map((script) => ['node', [script]])];
}

/** Why `worktree` has no packages, or `null`. The checkout lends its own when they are the ones `worktree` locks. */
function packagesRefusal({ repo, worktree, install, log }) {
  const textOf = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
  const modules = join(repo, 'node_modules');
  // pnpm keeps the lockfile it installed from; the checkout's own may have been pulled since.
  const installed = textOf(join(modules, '.pnpm/lock.yaml'));
  if (existsSync(modules) && installed === textOf(join(worktree, 'pnpm-lock.yaml'))) {
    symlinkSync(modules, join(worktree, 'node_modules'));
    return null;
  }
  log("shared tests: installing the trial merge's own packages; this checkout has others");
  const [program, args] = install;
  const run = spawnSync(program, args, { cwd: worktree, encoding: 'utf8', timeout: RUN_TIMEOUT_MS });
  if (run.status === 0) return null;
  const last = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim().split('\n').at(-1);
  return `its packages could not be installed (${run.error?.message ?? last})`;
}

/** One command in `worktree`: `{ passed, ended, error, output }`. */
function runIn(worktree, [program, args]) {
  // `CI` would skip the contracts' setup, which builds the programs they start. A parent `node --test`
  // context would swallow the child runner's exit code.
  const { NODE_TEST_CONTEXT: _context, CI: _ci, ...env } = process.env;
  const run = spawnSync(program, args, { cwd: worktree, encoding: 'utf8', env, timeout: RUN_TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024 });
  return {
    passed: run.status === 0,
    ended: run.error ? run.error.message : run.signal ? `ended by ${run.signal}` : `exit ${run.status}`,
    error: Boolean(run.error),
    output: `${run.stdout ?? ''}${run.stderr ?? ''}`.replaceAll(worktree, '<tree>'),
  };
}

const COLOR = /\u001b\[[\d;]*m/g;
const TIME = /\b\d+(?:\.\d+)?\s?m?s\b/g;
/** What a test runner prints of tests that passed, of its totals and of the clock. */
const NOT_A_FAILURE = /^(?:[✓✔▶ℹ]|(?:RUN|Test Files|Tests|Start at|Duration)\b|$)/;

/** The lines of a failed run that name what failed, or its last ones when none does. */
function namesOfFailure({ output }) {
  const lines = output.replace(COLOR, '').split('\n').map((line) => line.trimEnd()).filter(Boolean);
  const named = [...new Set(lines.filter((line) => /^\s*(?:FAIL\s|✖|not ok\b|\w*(?:Error|Timeout)\w*:)/.test(line)))];
  return (named.length > 0 ? named : lines).slice(-8);
}

/** Whether two runs failed with the same words, in any order. A run that said nothing shows nothing. */
function failedAlike(one, other) {
  const failure = ({ output }) => output.replace(COLOR, '').split('\n')
    .map((line) => line.replace(TIME, '').trim()).filter((line) => !NOT_A_FAILURE.test(line)).sort().join('\n');
  return one.ended === other.ended && failure(one) !== '' && failure(one) === failure(other);
}

/** How `main` alone ends the command that failed on the trial merge; `null` when it could not be asked. */
function runOnMain({ repo, main, command, install, log }) {
  return withWorktree({ repo, commit: main, failed: () => null }, ({ worktree }) => {
    if (packagesRefusal({ repo, worktree, install, log })) return null;
    for (const step of setupCommands({ repo, worktree })) {
      const run = runIn(worktree, step);
      if (String(step) === String(command)) return run;
      if (!run.passed) return null;
    }
    return runIn(worktree, command);
  });
}

const quote = (value) => (/^[\w./@:=-]+$/.test(value) ? value : `'${value.replaceAll("'", `'"'"'`)}'`);
const display = (commands) => commands.map(([program, args]) => [program, ...args].map(quote).join(' ')).join(' && ');

/**
 * Build the trial merge of `head` onto `main`, find the shared tests and run them, with the type
 * check when `typecheckReason` gives one. A command that fails runs once more; when it fails again
 * and `main` alone fails it the same way here, the pull request did not cause it: it is listed in
 * `failsOnMain` and the others go on. Returns
 * `{ state: 'passed' | 'failed' | 'error', count, typecheck, command, detail, failsOnMain }`, where
 * `count` is the test files beside the contracts and `typecheck` that reason or `null`. `install`,
 * `contractCommands` and `typecheckCommands` stand in for tests.
 */
export function runSharedTests({ repo, main, head, prFiles, mainFiles, log = () => {}, install = INSTALL, contractCommands = CONTRACTS, typecheckCommands = TYPECHECK }) {
  const failed = (detail) => ({ state: 'error', count: 0, typecheck: null, command: null, detail });
  return withTrialMerge({ repo, main, head, failed }, ({ worktree }) => {
    const reach = createTestReach(worktree);
    const listed = makeGit(worktree).try('ls-files', '-z', '*.test.mjs');
    const nodeTests = listed.stdout.split('\0').filter((path) => NODE_TEST.test(path)).map((file) => [file, importClosure([file], worktree)]);
    const plan = sharedTestPlan({ reach, nodeTests, prFiles, mainFiles });
    const typecheck = typecheckReason({ root: worktree, prFiles, mainFiles });
    const refusal = packagesRefusal({ repo, worktree, install, log });
    if (refusal) return failed(refusal);
    const commands = [...setupCommands({ repo, worktree }), ...sharedTestCommands({ ...plan, typecheck: Boolean(typecheck) }, { contractCommands, typecheckCommands })];
    const command = `(trial merge ${String(main).slice(0, 9)}+${String(head).slice(0, 9)}) ${display(commands)}`;
    const failsOnMain = [];
    const end = (state, detail) => ({ state, count: plan.unit.length + plan.node.length, typecheck, command, detail, failsOnMain });
    if (typecheck) log(`shared tests: type check, because ${typecheck}`);
    log(`shared tests: ${command}`);
    for (const each of commands) {
      const [program, args] = each;
      const name = [program, ...(args[1] === 'tsc' ? args.slice(0, 4) : args.slice(0, 2))].join(' ');
      let run = runIn(worktree, each);
      if (run.passed) continue;
      if (run.error) return end('error', `${name}: ${run.ended}`);
      log(`shared tests: ${name}: ${run.ended}; running it once more`);
      for (const line of namesOfFailure(run)) log(`  ${line}`);
      run = runIn(worktree, each);
      if (run.passed) {
        log(`shared tests: ${name} passed the second time, so it is unsteady, not broken`);
        continue;
      }
      for (const line of run.output.trim().split('\n').slice(-30)) log(`  ${line}`);
      const alone = runOnMain({ repo, main, command: each, install, log });
      if (!alone || alone.passed || !failedAlike(alone, run)) {
        return end('failed', `${name}: ${run.ended}${alone && !alone.passed ? '; main alone fails it here too, but not with the same words' : ''}`);
      }
      log(`shared tests: main alone fails ${name} the same way on this computer, so the pull request did not cause it`);
      failsOnMain.push(name);
    }
    const detail = failsOnMain.length > 0 ? 'every other command exited 0' : 'every command exited 0';
    log(`shared tests: ${detail}`);
    return end('passed', detail);
  });
}
