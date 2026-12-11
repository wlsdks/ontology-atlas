/**
 * What a head's workflow runs prove when its rollup cannot: a workflow GitHub could not start
 * reports no check at all, so its contexts would read as "not yet" until the train times out.
 */

/**
 * After every workflow run for the head finished, how long a required context may stay unreported
 * before it counts as never reporting. The REST run list leads the GraphQL rollup by seconds to a
 * minute, and a late-triggered workflow can appear after the others finished; three minutes covers
 * both and is still a thirtieth of the train timeout.
 */
export const UNREPORTED_GRACE_MS = 3 * 60_000;

const reportsJobs = (rollup, runId) => rollup.some((check) => String(check?.detailsUrl ?? check?.targetUrl ?? '').includes(`/actions/runs/${runId}/`));

/**
 * Runs that ended without a job: `startup_failure`, or `failure` with zero jobs, which is how
 * GitHub records a workflow file it could not parse. No rerun can change either.
 */
export function brokenRuns({ runs = [], rollup = [], jobCount }) {
  const broken = [];
  for (const run of runs) {
    if (run.status !== 'completed') continue;
    const name = run.path || run.name;
    if (run.conclusion === 'startup_failure') {
      broken.push({ name, conclusion: 'never started (startup_failure)', url: run.url ?? null });
    } else if (run.conclusion === 'failure' && !reportsJobs(rollup, run.id) && jobCount(run.id) === 0) {
      broken.push({ name, conclusion: 'failed before any job ran (workflow file error)', url: run.url ?? null });
    }
  }
  return broken;
}

/** Every run for the head has finished, and there is at least one. */
export function allRunsFinished(runs = []) {
  return runs.length > 0 && runs.every((run) => run.status === 'completed');
}

/**
 * How many times one train, or one pull request's own run, reruns jobs no runner took before it
 * settles red. Counted apart from the one flaky rerun, which judges the code.
 */
export const RUNNER_RERUNS = 2;

/**
 * GitHub cancels a job no runner acquires in time: it ends with no runner name and no step, and
 * its annotation reads "not acquired by Runner". Nothing in the code ran, so nothing was judged.
 */
export function neverAcquiredRunner(job) {
  return job?.status === 'completed' && job.conclusion === 'cancelled' && !job.runner_name && Number(job.steps ?? 0) === 0;
}

const runIdFromUrl = (url) => /\/actions\/runs\/(\d+)/.exec(String(url ?? ''))?.[1] ?? null;
const jobIdFromUrl = (url) => Number(/\/actions\/runs\/\d+\/job\/(\d+)/.exec(String(url ?? ''))?.[1] ?? Number.NaN);

/**
 * What a red made only of cancelled contexts asks for, judged from its runs' jobs:
 *
 * - `rerun` (`runIds`): every cancelled context is a job no runner took, and reruns remain.
 * - `capacity` (`names`): the same, with `reruns` already at `limit`.
 * - `wait`: those jobs are queued again, as right after a rerun while the rollup still lags, or
 *   another job of their runs is still going: GitHub reruns only a finished run.
 * - `none`: a real failure, a job that ran steps, or a run whose jobs could not be read; the red
 *   stands as it did.
 *
 * `failed` is the red's `{ name, conclusion, url }` rows; `jobsOf(runId)` lists the run's jobs on
 * its latest attempt as `{ id, name, status, conclusion, runner_name, steps }`, `steps` counted,
 * or `null` when unreadable.
 */
export function cancelledRedVerdict({ failed = [], jobsOf, reruns = 0, limit = RUNNER_RERUNS }) {
  if (failed.length === 0 || failed.some((check) => String(check.conclusion ?? '').toUpperCase() !== 'CANCELLED')) return { action: 'none' };
  const runIds = [...new Set(failed.map((check) => runIdFromUrl(check.url)))];
  if (runIds.some((id) => !id)) return { action: 'none' };
  const jobs = new Map(runIds.map((id) => [id, jobsOf(id)]));
  if ([...jobs.values()].some((listed) => !Array.isArray(listed) || listed.length === 0)) return { action: 'none' };
  let requeued = false;
  for (const check of failed) {
    const listed = jobs.get(runIdFromUrl(check.url));
    const job = listed.find((candidate) => candidate.id === jobIdFromUrl(check.url)) ?? listed.find((candidate) => candidate.name === check.name);
    if (job && job.status !== 'completed') requeued = true;
    else if (!neverAcquiredRunner(job)) return { action: 'none' };
  }
  const going = [...jobs.values()].some((listed) => listed.some((job) => job.status !== 'completed'));
  if (requeued || going) return { action: 'wait' };
  const names = [...new Set(failed.map((check) => check.name))];
  return reruns < limit ? { action: 'rerun', runIds, names } : { action: 'capacity', runIds, names };
}
