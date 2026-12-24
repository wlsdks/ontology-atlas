/** The one decision on a pull request's red own run: rerun its failed jobs, wait, or hand it back. */

import { runIdsFromChecks } from '../landing-train.mjs';
import { runStillGoing } from './check-state.mjs';
import { RUNNER_RERUNS, cancelledRedVerdict, rerunVerdict } from './workflow-runs.mjs';

/**
 * `judge(pr, failed)` for one process, which remembers what it reran. It asks for one rerun of only
 * the failed jobs per head, when the runner rather than the code failed them (`rerunVerdict`), and
 * for `RUNNER_RERUNS` of jobs no runner took, which judge no code and so spend neither that one
 * rerun nor the attempt number it expects. `action` is one of:
 *
 * - `rerun`: it asked for one.
 * - `wait`: the run still has jobs going; GitHub reruns only a finished run.
 * - `not-run`: only cancellations: something replaced the run.
 * - `capacity`: no runner took a job, rerun after rerun; `why` says which.
 * - `red`: the red stands, `why` says why, and `reran` that its failed jobs ran again already.
 *
 * `unreadable` marks an answer GitHub's silence on the run's jobs or attempt left undecided.
 */
export function ownRunReruns({ deps, flaky = [] }) {
  const { gh, log } = deps;
  const rerunHeads = new Set();
  const runnerReruns = new Map();
  const runnerRerunsOf = new Map();
  return (pr, failed) => {
    const sha = pr.headRefOid;
    let unreadable = false;
    const jobsOf = (id) => {
      const jobs = gh.listRunJobs?.(id) ?? null;
      if (!jobs) unreadable = true;
      return jobs;
    };
    const answer = (action, why = null, reran = false) => ({ action, why, reran, unreadable });
    const spent = runnerReruns.get(sha) ?? 0;
    const unacquired = cancelledRedVerdict({ failed, jobsOf, reruns: spent });
    if (unacquired.action === 'wait') return answer('wait');
    if (unacquired.action === 'capacity') {
      return answer('capacity', `no runner took ${unacquired.names.join(', ')} after ${RUNNER_RERUNS} reruns of run ${unacquired.runIds.join(', ')}; that is runner capacity, not the code`);
    }
    if (unacquired.action === 'rerun') {
      runnerReruns.set(sha, spent + 1);
      for (const id of unacquired.runIds) runnerRerunsOf.set(id, (runnerRerunsOf.get(id) ?? 0) + 1);
      if (unacquired.runIds.some((id) => !gh.rerunFailed(id))) return answer('red', `GitHub refused to rerun run ${unacquired.runIds.join(', ')}`);
      log(`PR #${pr.number}: ${unacquired.names.join(', ')} was cancelled before any runner took it at ${sha.slice(0, 9)}; `
        + `rerunning run ${unacquired.runIds.join(', ')} on the same head (${spent + 1} of ${RUNNER_RERUNS})`);
      return answer('rerun');
    }
    if (rerunHeads.has(sha)) return answer('red', null, true);
    if (!failed.some((check) => check.conclusion === 'FAILURE')) return answer('not-run');
    const verdict = rerunVerdict({ failed, jobsOf, flaky });
    if (!verdict.rerun) return answer('red', verdict.why);
    const ids = runIdsFromChecks(failed);
    if (ids.length === 0) return answer('red', 'no workflow run to rerun was named');
    if (ids.some((id) => runStillGoing(pr.statusCheckRollup, id))) return answer('wait');
    // A run on a second attempt was rerun already, by this lander or anyone; an unreadable attempt
    // is not a first.
    const attempts = ids.map((id) => gh.readRunAttempt?.(id) ?? null);
    if (attempts.includes(null)) unreadable = true;
    if (attempts.some((attempt, index) => attempt !== 1 + (runnerRerunsOf.get(ids[index]) ?? 0))) return answer('red', 'its run was rerun already', true);
    rerunHeads.add(sha);
    if (ids.some((id) => !gh.rerunFailed(id))) return answer('red', `GitHub refused to rerun run ${ids.join(', ')}`);
    log(`PR #${pr.number} is red on ${failed.map((check) => check.name).join(', ')} at ${sha.slice(0, 9)}, `
      + `${verdict.cause === 'flaky' ? 'named --flaky' : 'stopped before any step judged the code'}; `
      + `re-running only the failed jobs of run ${ids.join(', ')} once on the same head before handing it back`);
    return answer('rerun');
  };
}
