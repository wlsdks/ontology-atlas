/**
 * The tests a head behind `main` shares with `main`, run on the trial-merged tree.
 *
 * Two disjoint changes can still break each other through a file one imports and the other
 * changed. The import graph names the tests that reach both sides; only those can see such a
 * break, so they run in a detached worktree of the trial merge, removed afterwards.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { programPath, serverBuildInputs } from '../../../../mcp/src/index.js';
import { createTestReach, importClosure } from '../../import-graph/test-reach.mjs';
import { makeGit } from '../../../landing/bundle-branches.mjs';
import { programState } from '../../../mcp/server-build/build-stale-server.mjs';

const MESSAGE_PART = /^messages\/[^/]+\/[^/]+\.json$/;
const NODE_TEST = /\.test\.mjs$/;
const RUN_TIMEOUT_MS = 20 * 60_000;
const unique = (values) => [...new Set(values)];

/** A changed message part reaches what imports the composed `messages/<locale>.json`. */
const withComposites = (paths) => unique([
  ...paths,
  ...paths.filter((path) => MESSAGE_PART.test(path)).map((path) => `messages/${path.split('/')[1]}.json`),
]);

/**
 * The test files that reach both sides. `reach` is `createTestReach` on the merged tree;
 * `nodeTests` pairs each `*.test.mjs` file with its import closure there.
 */
export function sharedTestPlan({ reach, nodeTests, prFiles, mainFiles }) {
  const pr = reach.testsReaching(withComposites(prFiles));
  const main = reach.testsReaching(withComposites(mainFiles));
  const both = (left, right) => left.filter((path) => right.includes(path));
  const vitest = unique([...both(pr.unit, main.unit), ...both(pr.contract, main.contract)]).sort();
  const prSet = new Set(prFiles);
  const mainSet = new Set(mainFiles);
  const node = nodeTests
    .filter(([, closure]) => [...closure].some((path) => prSet.has(path)) && [...closure].some((path) => mainSet.has(path)))
    .map(([file]) => file)
    .sort();
  return { vitest, node };
}

/** The commands that run a plan, as `[program, args]`, in order. */
export function sharedTestCommands({ vitest, node }) {
  const commands = [];
  // The generated vault data is gitignored; unit tests read it, so it is built first.
  if (vitest.length > 0) commands.push(['node', ['scripts/docs-vault/build-docs-vault.mjs']], ['pnpm', ['exec', 'vitest', 'run', ...vitest]]);
  if (node.length > 0) commands.push(['node', ['--test', ...node]]);
  return commands;
}

/**
 * Copy the checkout's current MCP program into the trial worktree when the trial merge builds the
 * same one; the copy's fresh time makes the launcher accept it. `null` when lent, else why not.
 */
function lendMcpProgram({ repo, worktree, git, commit }) {
  if (programState(repo) !== 'current') return 'the checkout has no current MCP program';
  const inputs = serverBuildInputs(repo).map((file) => relative(repo, file));
  const merged = serverBuildInputs(worktree).map((file) => relative(worktree, file));
  const same = inputs.length === merged.length && inputs.every((file) => merged.includes(file));
  if (!same || git.try('diff', '--quiet', commit, '--', ...inputs).status !== 0) return 'the trial merge builds a different MCP program';
  const target = programPath(worktree);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(programPath(repo), target);
  chmodSync(target, 0o755);
  return null;
}

const quote = (value) => (/^[\w./@:=-]+$/.test(value) ? value : `'${value.replaceAll("'", `'"'"'`)}'`);
const display = (commands) => commands.map(([program, args]) => [program, ...args].map(quote).join(' ')).join(' && ');

/**
 * Build the trial merge of `head` onto `main`, find the shared tests and run them. Returns
 * `{ state: 'empty' | 'passed' | 'failed' | 'error', count, command, detail }`.
 */
export function runSharedTests({ repo, main, head, prFiles, mainFiles, log = () => {} }) {
  const git = makeGit(repo);
  const tree = git.try('merge-tree', '--write-tree', '--no-messages', main, head);
  if (tree.status !== 0) return { state: 'error', count: 0, command: null, detail: 'the trial merge did not produce a tree' };
  const identity = { GIT_AUTHOR_NAME: 'pr-land', GIT_AUTHOR_EMAIL: 'pr-land@localhost', GIT_COMMITTER_NAME: 'pr-land', GIT_COMMITTER_EMAIL: 'pr-land@localhost' };
  const commit = spawnSync('git', ['commit-tree', tree.stdout.split('\n')[0], '-p', main, '-p', head, '-m', 'pr:land trial merge'], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, ...identity },
  });
  if (commit.status !== 0) return { state: 'error', count: 0, command: null, detail: 'the trial merge could not be committed' };
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-shared-tests-')));
  const worktree = join(scratch, 'tree');
  try {
    if (git.try('worktree', 'add', '--detach', '--quiet', worktree, commit.stdout.trim()).status !== 0) {
      return { state: 'error', count: 0, command: null, detail: 'the trial-merge worktree could not be added' };
    }
    const reach = createTestReach(worktree);
    const listed = makeGit(worktree).try('ls-files', '-z', '*.test.mjs');
    const nodeTests = listed.stdout.split('\0').filter((path) => NODE_TEST.test(path)).map((file) => [file, importClosure([file], worktree)]);
    const plan = sharedTestPlan({ reach, nodeTests, prFiles, mainFiles });
    const count = plan.vitest.length + plan.node.length;
    if (count === 0) return { state: 'empty', count, command: null, detail: 'no test reaches both sides' };
    const modules = join(repo, 'node_modules');
    if (existsSync(modules)) symlinkSync(modules, join(worktree, 'node_modules'));
    else if (plan.vitest.length > 0) return { state: 'error', count, command: null, detail: `${modules} is missing; run pnpm install` };
    if (plan.vitest.length > 0) {
      const notLent = lendMcpProgram({ repo, worktree, git, commit: commit.stdout.trim() });
      if (notLent) log(`shared tests: ${notLent}, so a contract that starts it fails and the train runs it`);
    }
    const commands = sharedTestCommands(plan);
    const command = `(trial merge ${String(main).slice(0, 9)}+${String(head).slice(0, 9)}) ${display(commands)}`;
    log(`shared tests: ${command}`);
    // `CI` skips the contracts' local MCP program build, which `lendMcpProgram` stands in for.
    // A parent `node --test` context would swallow the child runner's exit code.
    const { NODE_TEST_CONTEXT: _context, ...env } = { ...process.env, CI: '1' };
    for (const [program, args] of commands) {
      const run = spawnSync(program, args, { cwd: worktree, encoding: 'utf8', env, timeout: RUN_TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024 });
      if (run.status !== 0) {
        const tail = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim().split('\n').slice(-30);
        for (const line of tail) log(`  ${line}`);
        const why = run.error ? run.error.message : run.signal ? `ended by ${run.signal}` : `exit ${run.status}`;
        return { state: 'failed', count, command, detail: `${[program, ...args.slice(0, 2)].join(' ')}: ${why}` };
      }
    }
    return { state: 'passed', count, command, detail: 'every command exited 0' };
  } finally {
    git.try('worktree', 'remove', '--force', worktree);
    rmSync(scratch, { recursive: true, force: true });
    git.try('worktree', 'prune');
  }
}
