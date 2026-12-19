import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** The caller's environment without what would point Git or a test runner at another run. */
export function cleanEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^(?:GIT_|VITEST|NODE_TEST_|NODE_V8_COVERAGE)/.test(key)));
}

export function gitIn(cwd, env) {
  return (args, { allowFail = false } = {}) => {
    // No hook runs in the temporary worktree: a checkout there must not start a Rust build.
    const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (result.status === 0) return result.stdout;
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} failed: ${String(result.stderr ?? result.error?.message).trim()}`);
  };
}

/** A real folder of links, so what a runner caches under `node_modules` stays in the copy. */
function linkNodeModules(from, to) {
  if (!existsSync(from)) return;
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) if (name !== '.vite' && name !== '.cache') symlinkSync(path.join(from, name), path.join(to, name));
}

/** Removes the copies of runs that were killed outright, which no handler could tidy. */
function removeAbandoned(git) {
  for (const [, tree, holder, pid] of git(['worktree', 'list', '--porcelain']).matchAll(/^worktree ((.*\/atlas-fail-first-(\d+)-[^/\n]+)\/tree)$/gm)) {
    if (isAlive(Number(pid))) continue;
    rmSync(holder, { recursive: true, force: true });
    git(['worktree', 'remove', '--force', tree], { allowFail: true });
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * A detached worktree in the system's temporary folder that borrows `root`'s `node_modules`, and
 * the programs running in it. `remove()` ends both; it also runs on Ctrl+C, `kill` and hang-up.
 */
export function openOldWorktree(root, env, { onSignal = (code) => process.exit(code) } = {}) {
  const git = gitIn(root, env);
  removeAbandoned(git);
  const holder = realpathSync(mkdtempSync(path.join(tmpdir(), `atlas-fail-first-${process.pid}-`)));
  const tree = path.join(holder, 'tree');
  const running = new Set();
  const signals = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
  const handlers = Object.entries(signals).map(([signal, code]) => [signal, () => { remove(); onSignal(code); }]);
  let removed = false;

  function remove() {
    if (removed) return;
    removed = true;
    for (const child of running) stop(child);
    // The files first: Git forgets a worktree whose folder is gone, but keeps one it could not empty.
    rmSync(holder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    git(['worktree', 'remove', '--force', tree], { allowFail: true });
    for (const [signal, handler] of handlers) process.off(signal, handler);
  }

  for (const [signal, handler] of handlers) process.on(signal, handler);
  try {
    git(['worktree', 'add', '--quiet', '--detach', '--no-checkout', tree, 'HEAD']);
    linkNodeModules(path.join(root, 'node_modules'), path.join(tree, 'node_modules'));
  } catch (error) {
    remove();
    throw error;
  }

  return {
    holder,
    tree,
    git: gitIn(tree, env),
    remove,
    /** Runs a program in the worktree in a process group of its own, ended at `deadline`. */
    run(command, args, { extraEnv = {}, deadline = Infinity } = {}) {
      return new Promise((resolve) => {
        if (Date.now() >= deadline) return resolve({ timedOut: true, output: '' });
        const child = spawn(command, args, { cwd: tree, env: { ...env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
        running.add(child);
        let output = '';
        let timedOut = false;
        const keep = (chunk) => { output = `${output}${chunk}`.slice(-20_000); };
        child.stdout.on('data', keep);
        child.stderr.on('data', keep);
        const timer = deadline === Infinity ? null : setTimeout(() => { timedOut = true; stop(child); }, deadline - Date.now());
        const done = (status) => { clearTimeout(timer); running.delete(child); resolve({ status, timedOut, output }); };
        child.on('error', (error) => { keep(error.message); done(null); });
        child.on('close', done);
      });
    },
  };
}

function stop(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // The group is already gone.
  }
}
