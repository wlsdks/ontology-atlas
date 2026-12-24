/** The one decision on a pull request's red own run: rerun its failed jobs, wait, or hand it back. */

import { runStillGoing } from './check-state.mjs';
import { rerunVerdict, runIdsFromChecks } from './workflow-runs.mjs';

/**
 * `judge(pr, failed)` for one process, which remembers what it reran. It asks for one rerun of only
 * the failed jobs per head, when the runner rather than the code failed them (`rerunVerdict`).
 * `action` is one of:
 *
 * - `rerun`: it asked for one.
 * - `wait`: the run still has jobs going; GitHub reruns only a finished run.
 * - `not-run`: only cancellations: something replaced the run, or no runner took a job, which
 *   `rerun-lost-jobs.yml` runs again.
 * - `red`: the red stands, `why` says why, and `reran` that its failed jobs ran again already.
 */
export function ownRunReruns({ deps, flaky = [] }) {
  const { gh, log } = deps;
  const rerunHeads = new Set();
  return (pr, failed) => {
    const sha = pr.headRefOid;
    const answer = (action, why = null, reran = false) => ({ action, why, reran });
    if (failed.some((check) => check.broken)) return answer('red', 'GitHub could not start that workflow file, which a rerun does not change');
    if (rerunHeads.has(sha)) return answer('red', null, true);
    if (!failed.some((check) => check.conclusion === 'FAILURE')) return answer('not-run');
    const verdict = rerunVerdict({ failed, jobsOf: (id) => gh.listRunJobs(id), flaky });
    if (!verdict.rerun) return answer('red', verdict.why);
    const ids = runIdsFromChecks(failed);
    if (ids.length === 0) return answer('red', 'no workflow run to rerun was named');
    if (ids.some((id) => runStillGoing(pr.statusCheckRollup, id))) return answer('wait');
    // A run on a second attempt was rerun already, by this lander or anyone; an unreadable attempt
    // is not a first.
    const attempts = ids.map((id) => gh.readRunAttempt(id));
    if (attempts.some((attempt) => attempt !== 1)) return answer('red', 'its run was rerun already', true);
    rerunHeads.add(sha);
    if (ids.some((id) => !gh.rerunFailed(id))) return answer('red', `GitHub refused to rerun run ${ids.join(', ')}`);
    log(`PR #${pr.number} is red on ${failed.map((check) => check.name).join(', ')} at ${sha.slice(0, 9)}, `
      + `${verdict.cause === 'flaky' ? 'named --flaky' : 'stopped before any step judged the code'}; `
      + `re-running only the failed jobs of run ${ids.join(', ')} once on the same head before handing it back`);
    return answer('rerun');
  };
}
