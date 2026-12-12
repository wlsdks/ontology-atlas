import { spawnSync } from 'node:child_process';

/**
 * Which other worktrees of this clone are changing a file this one changes, committed or not. An
 * open pull request shows the same only once a branch is pushed, so two sessions on one computer
 * used to learn of it when the second one failed to land. Git holds every fact this needs: nothing
 * is registered, leased or stored, and nothing is blocked, because two edits of one file often merge.
 */

const NAMED_FILES = 3;

/** A Git hook exports `GIT_DIR` and the index; with them set, every worktree would answer as this one. */
function gitFreeEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
}

function output(spawn, cwd, args) {
  const result = spawn('git', args, { cwd, encoding: 'utf8', env: gitFreeEnv(), maxBuffer: 64 * 1024 * 1024 });
  return (result.status ?? 1) === 0 ? String(result.stdout ?? '') : '';
}

const lines = (spawn, cwd, args) => output(spawn, cwd, args).split('\n').filter(Boolean);

/**
 * Every file a worktree changes against `base`: its commits, its edits and its new files. An edit
 * that only brings the file to what `base` holds is a merge of `base` in progress, not a change.
 */
function worktreeFiles(cwd, { base, spawn }) {
  const edited = lines(spawn, cwd, ['diff', '--name-only', 'HEAD', '--']);
  const unlikeBase = new Set(edited.length > 0 ? lines(spawn, cwd, ['diff', '--name-only', base, '--']) : []);
  return new Set([
    ...lines(spawn, cwd, ['diff', '--name-only', `${base}...HEAD`, '--']),
    ...edited.filter((file) => unlikeBase.has(file)),
    ...lines(spawn, cwd, ['ls-files', '--others', '--exclude-standard', '--full-name', ':/']),
  ]);
}

/** Parses `git worktree list --porcelain`, leaving out bare entries and folders that are gone. */
function parseWorktrees(porcelain) {
  return porcelain.split('\n\n').map((block) => {
    const field = (name) => block.split('\n').find((line) => line === name || line.startsWith(`${name} `));
    const path = field('worktree')?.slice('worktree '.length);
    if (!path || field('bare') || field('prunable')) return null;
    return { path, branch: field('branch')?.slice('branch refs/heads/'.length) ?? 'detached HEAD' };
  }).filter(Boolean);
}

/** The other worktrees that share changed files with the one at `cwd`, most shared first. */
export function worktreeOverlaps({ cwd = process.cwd(), base = 'origin/main', spawn = spawnSync } = {}) {
  const [here] = lines(spawn, cwd, ['rev-parse', '--show-toplevel']);
  if (!here) return [];
  const others = parseWorktrees(output(spawn, cwd, ['worktree', 'list', '--porcelain']))
    .filter((worktree) => worktree.path !== here);
  if (others.length === 0) return [];
  const own = worktreeFiles(here, { base, spawn });
  if (own.size === 0) return [];
  return others
    .map((worktree) => ({ ...worktree, files: [...worktreeFiles(worktree.path, { base, spawn })].filter((file) => own.has(file)).sort() }))
    .filter((worktree) => worktree.files.length > 0)
    .sort((a, b) => b.files.length - a.files.length);
}

export function formatWorktreeOverlaps(overlaps) {
  if (overlaps.length === 0) return '';
  const rows = overlaps.map(({ path, branch, files }) => {
    const more = files.length > NAMED_FILES ? `, and ${files.length - NAMED_FILES} more` : '';
    return `  ${branch} (${path}) ${files.length} ${files.length === 1 ? 'file' : 'files'}: ${files.slice(0, NAMED_FILES).join(', ')}${more}`;
  });
  return [
    '[worktrees] Another worktree is changing files this one changes. Nothing is blocked; whoever lands second merges them, so land the smaller change early or leave those files to one session:',
    ...rows,
    '',
  ].join('\n');
}
