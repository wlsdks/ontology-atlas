/** Git calls for `pnpm conflicts:resolve`: raw output, literal paths, and blobs read in one batch. */
import { spawnWithInput } from '../../spawn-with-input.mjs';

const MAX_OUTPUT = 1024 * 1024 * 1024;

/** A hook's `GIT_DIR` or `GIT_INDEX_FILE` would answer for another worktree, so none is passed on. */
function gitEnv(extra = {}) {
  const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'));
  return { ...Object.fromEntries(inherited), GIT_LITERAL_PATHSPECS: '1', LC_ALL: 'C', ...extra };
}

export const splitNul = (text) => text.split('\0').filter(Boolean);

export function createGit(cwd) {
  const run = (args, { input, env, encoding = 'utf8' } = {}) =>
    spawnWithInput('git', args, { cwd, input, encoding, env: gitEnv(env), maxBuffer: MAX_OUTPUT });
  const out = (args, options) => {
    const result = run(args, options);
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`);
    return result.stdout;
  };
  return { run, out, line: (...args) => out(args).trim(), blobs: (specs) => readBlobs(out, specs) };
}

/** Text of each `<rev>:<path>` or object id; null when there is no such blob or it is binary. */
function readBlobs(out, specs) {
  if (specs.length === 0) return [];
  const bytes = out(['cat-file', '--batch'], { input: Buffer.from(`${specs.join('\n')}\n`), encoding: 'buffer' });
  let at = 0;
  return specs.map(() => {
    const headerEnd = bytes.indexOf(10, at);
    const header = bytes.subarray(at, headerEnd).toString('utf8');
    at = headerEnd + 1;
    const [, type, size] = / (\w+) (\d+)$/.exec(header) ?? [];
    if (!type) return null;
    const body = bytes.subarray(at, at + Number(size));
    at += Number(size) + 1;
    return type !== 'blob' || body.includes(0) ? null : body.toString('utf8');
  });
}

/** Paths that differ between two commits or trees; a rename counts as both of its paths. */
export function changedPaths(git, from, to) {
  return splitNul(git.out(['diff', '--name-only', '--no-renames', '-z', from, to]));
}
