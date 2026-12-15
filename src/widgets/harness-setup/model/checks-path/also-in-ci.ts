import type { ChecksPath, CommandRow, JobRow } from './checks-path-types';
import { commandChecks } from './job-groups';

/**
 * Whether a pull request's CI runs what a Push command checks, from the files alone:
 * `ci` names the jobs that run the same check identity, `local` is a check no such job runs, and
 * `cantTell` is a script or program Atlas does not read that no job runs as written.
 */
export type AlsoInCi =
  | { state: 'ci'; jobs: readonly JobRow[] }
  | { state: 'local' }
  | { state: 'cantTell' };

/**
 * Each Push command row's answer, keyed by row id; a command that checks nothing (a build) and a
 * repository with no workflow get none. O(commands × jobs × local checks).
 */
export function alsoInCi(path: ChecksPath): ReadonlyMap<string, AlsoInCi> {
  const answers = new Map<string, AlsoInCi>();
  if (!path.hasCi) return answers;
  const jobs = (path.stages.find((stage) => stage.id === 'pullRequest')?.groups ?? [])
    .flatMap((group) => group.rows)
    .filter((row): row is JobRow => row.kind === 'job');
  const commands = (path.stages.find((stage) => stage.id === 'push')?.groups ?? [])
    .flatMap((group) => group.rows)
    .filter((row): row is CommandRow => row.kind === 'command');
  for (const row of commands) {
    const { identities, unread } = commandChecks(row.command, path.checkNames);
    if (identities.length === 0) continue;
    const same = new Set(identities);
    const running = jobs.filter((job) => job.verdict.localChecks.some((check) => same.has(check.identity)));
    answers.set(row.id, running.length > 0 ? { state: 'ci', jobs: running } : unread ? { state: 'cantTell' } : { state: 'local' });
  }
  return answers;
}
