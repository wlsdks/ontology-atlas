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
 * settles red. Counted apart from the one rerun of an infrastructure or `--flaky` failure.
 */
export const RUNNER_RERUNS = 2;

/**
 * GitHub cancels a job no runner acquires in time: it ends with no runner name and no step, and
 * its annotation reads "not acquired by Runner". Nothing in the code ran, so nothing was judged.
 */
export function neverAcquiredRunner(job) {
  return job?.status === 'completed' && job.conclusion === 'cancelled' && !job.runner_name && Number(job.steps ?? 0) === 0;
}

/**
 * Steps that prepare a runner rather than judge the code: the runner itself, the checkout, a
 * toolchain, a dependency install, a cache, an artifact another job hands over. A failure there is
 * the network, a registry or the runner, which a rerun of the same commit may clear.
 */
const SETUP_STEP = /^(?:Set up job|Set ?up |Checkout\b|Install |Enable Corepack|Cache |Restore |Download |Look up |Wait for )/i;

/**
 * Steps that only read other jobs' results: `Required checks` (`Require every lane`, the one context
 * `main`'s protection requires) and the `Unit · Contract` and Windows aggregates. A job that failed
 * there failed because a lane did, so it does not vote; the lanes it read do.
 */
const AGGREGATE_STEP = /^Require every /;

/**
 * Whether a red's failed jobs may run again on the same commit, and why not. It reads every job of
 * the runs the red names, so an aggregate context alone still reaches the lanes behind it. A lane
 * may run again when it stopped at a setup step, or with no step stopped at all (its runner was
 * lost, or it timed out between steps), or when the person landing named it with `--flaky`. Any
 * other step judged the code, and a rerun judges it again: of 13 one-time reruns up to
 * 2026-12-20, 8 failed the same way (about 33 job-minutes) and 3 turned a flaky test green
 * without anyone seeing it. A run whose jobs cannot be read is not known to be the runner's, so it
 * is not rerun either.
 *
 * `failed` is the red's `{ name, conclusion, url }` rows; `jobsOf(runId)` lists a run's jobs with
 * `stopped_steps`, the steps that ended failed, cancelled or timed out, or `null` when unreadable.
 * Answers `{ rerun: true, cause: 'infrastructure' | 'flaky' }` or `{ rerun: false, why }`.
 */
export function rerunVerdict({ failed = [], jobsOf, flaky = [] }) {
  const judged = failed.filter((check) => ['FAILURE', 'TIMED_OUT'].includes(String(check.conclusion ?? '').toUpperCase()));
  if (judged.length === 0) return { rerun: false, why: 'nothing failed, so nothing a rerun would judge' };
  const named = new Set(flaky);
  if (judged.every((check) => named.has(check.name))) return { rerun: true, cause: 'flaky' };
  const runIds = [...new Set(judged.map((check) => runIdFromUrl(check.url ?? check.detailsUrl)))];
  if (runIds.some((id) => !id)) return { rerun: false, why: 'a failed context names no workflow run, so its failure is not known to be the runner\'s' };
  const lanes = [];
  for (const runId of runIds) {
    const jobs = jobsOf(runId);
    if (!Array.isArray(jobs)) return { rerun: false, why: `the jobs of run ${runId} could not be read, so its failure is not known to be the runner's` };
    for (const job of jobs) {
      if (!['failure', 'timed_out'].includes(String(job?.conclusion ?? '').toLowerCase())) continue;
      if (!Array.isArray(job.stopped_steps)) return { rerun: false, why: `the steps of ${job.name} could not be read, so its failure is not known to be the runner's` };
      if (job.stopped_steps.length > 0 && job.stopped_steps.every((step) => AGGREGATE_STEP.test(step))) continue;
      lanes.push(job);
    }
  }
  if (lanes.length === 0) return { rerun: false, why: 'only a job that reads other jobs failed, and no job it reads failed, so nothing a rerun would judge' };
  const code = lanes.filter((job) => !named.has(job.name)).flatMap((job) => job.stopped_steps.filter((step) => !SETUP_STEP.test(step)));
  if (code.length > 0) {
    return { rerun: false, why: `it failed at ${[...new Set(code)].join(', ')}, which judges the code; a rerun of the same commit judges it again` };
  }
  return { rerun: true, cause: lanes.every((job) => named.has(job.name)) ? 'flaky' : 'infrastructure' };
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
