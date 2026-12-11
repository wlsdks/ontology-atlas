/**
 * The tests a head behind `main` shares with `main`, run on the trial-merged tree.
 *
 * Two disjoint changes can still break each other through a file one imports and the other
 * changed. The import graph names the tests that reach both sides; only those can see such a
 * break, so they run in a detached worktree of the trial merge, removed afterwards. Vitest strips
 * types, so when a changed TypeScript file on one side imports a file the other side changed, the
 * type check runs there too.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative } from 'node:path';

import { programPath, serverBuildInputs } from '../../../../mcp/src/index.js';
import { createTestReach, importClosure } from '../../import-graph/test-reach.mjs';
import { makeGit } from '../../../landing/bundle-branches.mjs';
import { MATERIALIZERS } from '../../../prepare-worktree.mjs';
import { programState } from '../../../mcp/server-build/build-stale-server.mjs';

const MESSAGE_PART = /^messages\/[^/]+\/[^/]+\.json$/;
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
 * The commands that run a plan, as `[program, args]`, in order. `materializers` are the scripts that
 * write the gitignored vault data and composed messages tests and types read; `typecheckCommands`
 * stand in for the type check.
 */
export function sharedTestCommands({ vitest, node, typecheck = false }, { materializers = MATERIALIZERS, typecheckCommands = TYPECHECK } = {}) {
  const commands = [];
  if (vitest.length > 0 || typecheck) commands.push(...materializers.map((script) => ['node', [script]]));
  if (vitest.length > 0) commands.push(['pnpm', ['exec', 'vitest', 'run', ...vitest]]);
  if (node.length > 0) commands.push(['node', ['--test', ...node]]);
  if (typecheck) commands.push(...typecheckCommands);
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
 * Build the trial merge of `head` onto `main`, find the shared tests and run them, with the type
 * check when `typecheckReason` gives one. Returns
 * `{ state: 'empty' | 'passed' | 'failed' | 'error', count, typecheck, command, detail }`, where
 * `typecheck` is that reason or `null`. `onExit` registers the worktree's removal for a signal
 * that ends the process mid-run and returns its unregister; `typecheckCommands` stands in for tests.
 */
export function runSharedTests({ repo, main, head, prFiles, mainFiles, log = () => {}, onExit = () => () => {}, typecheckCommands = TYPECHECK }) {
  const git = makeGit(repo);
  const tree = git.try('merge-tree', '--write-tree', '--no-messages', main, head);
  if (tree.status !== 0) return { state: 'error', count: 0, typecheck: null, command: null, detail: 'the trial merge did not produce a tree' };
  const identity = { GIT_AUTHOR_NAME: 'pr-land', GIT_AUTHOR_EMAIL: 'pr-land@localhost', GIT_COMMITTER_NAME: 'pr-land', GIT_COMMITTER_EMAIL: 'pr-land@localhost' };
  const commit = spawnSync('git', ['commit-tree', tree.stdout.split('\n')[0], '-p', main, '-p', head, '-m', 'pr:land trial merge'], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, ...identity },
  });
  if (commit.status !== 0) return { state: 'error', count: 0, typecheck: null, command: null, detail: 'the trial merge could not be committed' };
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-shared-tests-')));
  const worktree = join(scratch, 'tree');
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    git.try('worktree', 'remove', '--force', worktree);
    rmSync(scratch, { recursive: true, force: true });
    git.try('worktree', 'prune');
  };
  const unregister = onExit(remove);
  try {
    if (git.try('worktree', 'add', '--detach', '--quiet', worktree, commit.stdout.trim()).status !== 0) {
      return { state: 'error', count: 0, typecheck: null, command: null, detail: 'the trial-merge worktree could not be added' };
    }
    const reach = createTestReach(worktree);
    const listed = makeGit(worktree).try('ls-files', '-z', '*.test.mjs');
    const nodeTests = listed.stdout.split('\0').filter((path) => NODE_TEST.test(path)).map((file) => [file, importClosure([file], worktree)]);
    const plan = sharedTestPlan({ reach, nodeTests, prFiles, mainFiles });
    const count = plan.vitest.length + plan.node.length;
    const typecheck = typecheckReason({ root: worktree, prFiles, mainFiles });
    if (count === 0 && !typecheck) return { state: 'empty', count, typecheck, command: null, detail: 'no test reaches both sides and no changed TypeScript imports the other side' };
    const unrun = (detail) => ({ state: 'error', count, typecheck, command: null, detail });
    // The checkout's dependencies stand in for the trial merge's only when both lock the same ones.
    const lockfile = (root) => (existsSync(join(root, 'pnpm-lock.yaml')) ? readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8') : null);
    if (lockfile(repo) !== lockfile(worktree)) return unrun("the checkout's pnpm-lock.yaml differs from the trial merge's, so its node_modules would test other dependencies");
    const modules = join(repo, 'node_modules');
    if (existsSync(modules)) symlinkSync(modules, join(worktree, 'node_modules'));
    else if (plan.vitest.length > 0 || typecheck) return unrun(`${modules} is missing; run pnpm install`);
    if (plan.vitest.length > 0) {
      const notLent = lendMcpProgram({ repo, worktree, git, commit: commit.stdout.trim() });
      if (notLent) log(`shared tests: ${notLent}, so a contract that starts it fails and the train runs it`);
    }
    const materializers = MATERIALIZERS.filter((script) => existsSync(join(worktree, script)));
    const commands = sharedTestCommands({ ...plan, typecheck: Boolean(typecheck) }, { materializers, typecheckCommands });
    const command = `(trial merge ${String(main).slice(0, 9)}+${String(head).slice(0, 9)}) ${display(commands)}`;
    if (typecheck) log(`shared tests: type check, because ${typecheck}`);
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
        const shown = args[1] === 'tsc' ? args.slice(0, 4) : args.slice(0, 2);
        log(`shared tests: ${[program, ...shown].join(' ')}: ${why}`);
        return { state: 'failed', count, typecheck, command, detail: `${[program, ...shown].join(' ')}: ${why}` };
      }
    }
    log('shared tests: every command exited 0');
    return { state: 'passed', count, typecheck, command, detail: 'every command exited 0' };
  } finally {
    unregister();
    remove();
  }
}
