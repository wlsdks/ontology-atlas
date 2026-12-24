/**
 * Which event checks main, and which commit a CI run compares with. Both rules decide from text a workflow event supplies, so a
 * value that is not plainly a commit or a branch name is refused and the run stays exhaustive.
 */

/** The event that starts main's own runs, at most once an hour (`.github/workflows/main-checks.yml`). */
export const MAIN_EVENT = 'repository_dispatch';

/**
 * The newest of `commits` (space-separated, newest first, as GitHub lists the green runs of main's
 * own checks) that this run's commit contains, or `null`: each green run covered everything up to its commit.
 */
export function lastGreenCommit(commits, isAncestor) {
  return (commits ?? '').split(' ').find((commit) => /^[a-f0-9]{40}$/.test(commit) && !/^0+$/.test(commit) && isAncestor(commit)) ?? null;
}

/** An explicit, plain branch name a manual run may compare with, or `null` for anything else. */
export function comparableBranch(compareTo) {
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(compareTo) && !compareTo.includes('..') ? compareTo : null;
}
