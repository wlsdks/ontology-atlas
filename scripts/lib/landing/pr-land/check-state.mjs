/** What a pull request's check rollup proves: the newest result per context, required or not. */

import { JOB_OF_OUTPUT, MACOS_OUTPUTS } from '../../../ci/rust-impact.mjs';
import { brokenRuns } from './workflow-runs.mjs';

/** The macOS jobs of `windows-beta-check.yml`, the only ones a landing may leave to `main`. */
export const MACOS_JOBS = new Set(MACOS_OUTPUTS.map((output) => JOB_OF_OUTPUT[output]));

/** How long a macOS job no runner took holds a landing after every other check finished green. */
const MACOS_WAIT_MINUTES = 10;

/** Consecutive reads with no run reported before a landing asks GitHub again. */
export const EMPTY_BEFORE_REFIRE = 4;

/** What a landing says when no runner took a macOS job: in the log and on the pull request. */
export function macosUncheckedNote(jobs) {
  return `macOS was not checked before this merge: no runner took ${jobs.join(', ')}, and every other check had been green for ${MACOS_WAIT_MINUTES} minutes. The run of this merge on main asks for a Mac again; when that fails or gets none, \`pnpm main:health\` names it until a run of every Rust crate passes.`;
}

/** 2 means completed with a real result, 1 still running, 0 `SKIPPED`. */
function verdictRank(run) {
  const status = String(run?.status ?? run?.state ?? '').toUpperCase();
  const conclusion = String(run?.conclusion ?? run?.state ?? '').toUpperCase();
  if (status !== 'COMPLETED') return 1;
  return conclusion === 'SKIPPED' ? 0 : 2;
}

/**
 * When a rollup entry's check run **started**, which is what orders two runs. `startedAt`, not
 * `completedAt`: a superseded run is cancelled after its successor began, and GitHub writes
 * `0001-01-01T00:00:00Z` as the completion of anything in flight.
 */
function runStamp(run) {
  for (const field of [run?.startedAt, run?.completedAt]) {
    if (!field) continue;
    const ms = Date.parse(field);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function workflowRunId(check) {
  const id = /\/actions\/runs\/(\d+)\//.exec(String(check?.detailsUrl ?? check?.targetUrl ?? ''))?.[1];
  return id ? Number(id) : null;
}

/**
 * Drops a cancelled check whose workflow ran again on the same head. A run cancelled before its
 * matrix expanded leaves a job named `... ${{ matrix.shard }}/3` that its successor never reports,
 * so no newer result under that name would ever replace it.
 */
function withoutSupersededCancels(rollup) {
  const newestRun = new Map();
  for (const check of rollup) {
    const id = workflowRunId(check);
    if (id !== null && check.workflowName) newestRun.set(check.workflowName, Math.max(newestRun.get(check.workflowName) ?? 0, id));
  }
  return rollup.filter((check) => {
    if (String(check?.conclusion ?? '').toUpperCase() !== 'CANCELLED') return true;
    const id = workflowRunId(check);
    return id === null || !check.workflowName || id >= newestRun.get(check.workflowName);
  });
}

/**
 * The newest real result per context name. One name reports several times (a draft's `SKIPPED`,
 * the real run, a rerun): the newest run wins and rank breaks ties without stamps. Keeping the
 * last listed misread a real FAILURE as never ran.
 */
function latestByName(rollup = []) {
  const byName = new Map();
  for (const run of withoutSupersededCancels(rollup)) {
    const name = run?.name ?? run?.context;
    if (!name) continue;
    const held = byName.get(name);
    if (!held) {
      byName.set(name, run);
      continue;
    }
    const newer = runStamp(run) - runStamp(held);
    const better = newer > 0 || (newer === 0 && verdictRank(run) > verdictRank(held));
    if (better) byName.set(name, run);
  }
  return byName;
}

/** `NEUTRAL` passes, as GitHub counts it; `withUnfinishedRuns` holds a head whose runs may still change it. */
function isFailedRun(run) {
  const status = String(run?.status ?? run?.state ?? '').toUpperCase();
  if (status !== 'COMPLETED') return false;
  const conclusion = String(run?.conclusion ?? run?.state ?? '').toUpperCase();
  return !['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(conclusion);
}

const RUNNING_STATUSES = new Set(['QUEUED', 'IN_PROGRESS', 'WAITING', 'PENDING', 'REQUESTED', 'EXPECTED']);

function isRunningRun(run) {
  return RUNNING_STATUSES.has(String(run?.status ?? run?.state ?? '').toUpperCase());
}

/**
 * Every check that is not a required context: whether it failed, and whether it is still running.
 * A red unrequired lane must not pass as "every required context is green", and neither may one
 * that has not finished: the native Rust lanes outlast the required ones, so a merge that did not
 * wait for them could never see them fail. Accepting a lane is decided by name (`--allow-failing`),
 * which also stops waiting for it; never a blanket force.
 */
export function otherCheckState({ rollup = [], requiredContexts = [], allowFailing = [] }) {
  const required = new Set(requiredContexts);
  const allowed = new Set(allowFailing);
  const failed = [];
  const accepted = [];
  const running = [];
  for (const [name, run] of latestByName(rollup)) {
    if (required.has(name)) continue;
    if (isRunningRun(run) && !allowed.has(name)) {
      running.push(name);
      continue;
    }
    if (!isFailedRun(run)) continue;
    const row = {
      name,
      conclusion: String(run.conclusion ?? run.state ?? '').toUpperCase(),
      url: run.detailsUrl ?? run.targetUrl ?? null,
    };
    (allowed.has(name) ? accepted : failed).push(row);
  }
  const unmatched = [...allowed].filter((name) => !accepted.some((row) => row.name === name));
  const state = failed.length > 0 ? 'failed' : running.length > 0 ? 'running' : 'clear';
  return { state, failed, accepted, unmatched, running };
}

/**
 * Since when macOS job `name` has waited for a machine, in ms. `null` when an attempt of it on this
 * head ever had one: that attempt may have failed, and a rerun only queues the job again. `NaN` when
 * an attempt could not be read.
 */
function macosQueuedSince({ name, rollup, attemptsOf }) {
  const runIds = [...new Set(rollup.filter((check) => check.name === name).map(workflowRunId))];
  const attempts = runIds.map((id) => (id === null ? [] : attemptsOf(id) ?? []).filter((job) => job.name === name));
  if (attempts.flat().some((job) => job.runner_name || Number(job.steps ?? 0) > 0)) return null;
  if (attempts.some((listed) => listed.length === 0)) return Number.NaN;
  return Math.max(...attempts.flat().map((job) => Date.parse(job.created_at)));
}

/**
 * `other` with a macOS job no runner ever took, queued or cancelled by GitHub, read as running
 * until it and every other check have been still for `MACOS_WAIT_MINUTES`, then as `unchecked`: the
 * merge's own run on main checks macOS. A macOS job that ever started keeps its result, one whose
 * attempts cannot be read is waited for, and no other system's job is ever read this way.
 */
function leaveUntakenMacos({ rollup, checks, other, nowMs, attemptsOf }) {
  const byName = latestByName(rollup);
  const isCancelled = (name) => String(byName.get(name).conclusion).toUpperCase() === 'CANCELLED';
  const waiting = [...other.running, ...other.failed.map((row) => row.name)]
    .filter((name) => MACOS_JOBS.has(name) && (isCancelled(name) || String(byName.get(name).status).toUpperCase() === 'QUEUED'));
  if (waiting.length === 0) return other;
  const longEnough = (since) => nowMs - since >= MACOS_WAIT_MINUTES * 60_000;
  const finished = [...byName].filter(([name]) => !waiting.includes(name)).map(([, run]) => Date.parse(run.completedAt));
  const othersDone = checks.state === 'green' && longEnough(Math.max(...finished));
  const failed = other.failed.filter((row) => !waiting.includes(row.name));
  const running = other.running.filter((name) => !waiting.includes(name));
  const unchecked = [];
  for (const name of waiting) {
    // A queued one is awaited either way until then, so its attempts are not asked for.
    const since = isCancelled(name) || othersDone ? macosQueuedSince({ name, rollup, attemptsOf }) : Number.NaN;
    if (since === null && isCancelled(name)) failed.push(other.failed.find((row) => row.name === name));
    else if (since !== null && othersDone && longEnough(since)) unchecked.push(name);
    else running.push(name);
  }
  if (failed.length + running.length === 0) return { ...other, state: 'clear', failed, running, unchecked };
  running.push(...unchecked);
  return { ...other, state: failed.length > 0 ? 'failed' : 'running', failed, running };
}

/** The workflows of the head GitHub could not start, which no check in the rollup reports. */
export function readBrokenRuns({ pr, deps, runs = deps.gh.listWorkflowRuns(pr.headRefOid) }) {
  return brokenRuns({ runs: runs ?? [], rollup: pr.statusCheckRollup ?? [], jobCount: deps.gh.countRunJobs });
}

/**
 * `other` with every unfinished workflow run of the head read as running. Right after a rerun the
 * rollup lists none of its requeued jobs, so it reads clear while the run says `queued`; and CodeQL
 * reports `NEUTRAL`, which passes, until every language is analysed. A run list that cannot be read
 * may hold such a run. A run does not count when each of its unfinished jobs is named by
 * `--allow-failing` or is a macOS job `other` leaves to main; one of those a runner just took, which
 * the rollup shows some seconds late, does.
 */
function withUnfinishedRuns({ other, allowFailing, runs, jobsOf }) {
  const isLeftOpen = (run) => {
    if (allowFailing.length === 0 && !other.unchecked) return false;
    const going = (jobsOf(run.id) ?? []).filter((job) => job.status !== 'completed');
    return going.length > 0 && going.every((job) => allowFailing.includes(job.name) || (other.unchecked?.includes(job.name) && !job.runner_name));
  };
  const running = runs ? runs.filter((run) => run.status !== 'completed' && !isLeftOpen(run)).map((run) => run.name) : ['workflow runs GitHub did not list'];
  return running.length > 0 ? { ...other, state: 'running', running } : other;
}

/** The checks of a pull request's head as a landing judges them: `{ checks, other }`, required and not. */
export function readChecks({ pr, deps, requiredContexts, allowFailing = [] }) {
  const { gh } = deps;
  const rollup = pr.statusCheckRollup ?? [];
  const checks = requiredCheckState({ rollup, requiredContexts });
  const listed = otherCheckState({ rollup, requiredContexts, allowFailing });
  const other = leaveUntakenMacos({ rollup, checks, other: listed, nowMs: deps.now(), attemptsOf: (id) => gh.listRunJobs(id, { everyAttempt: true }) });
  if (checks.state !== 'green' || other.state !== 'clear') return { checks, other };
  const runs = gh.listWorkflowRuns(pr.headRefOid);
  const broken = readBrokenRuns({ pr, deps, runs }).filter((run) => !allowFailing.includes(run.name));
  if (broken.length > 0) return { checks, other: { ...other, state: 'failed', failed: broken } };
  return { checks, other: withUnfinishedRuns({ other, allowFailing, runs, jobsOf: (id) => gh.listRunJobs(id) }) };
}

/**
 * What its own run says about a pull request's head: `green`, `red` with the `failed` checks,
 * `running`, or `unrun` when nothing judged it and nothing is judging it. A draft is `unrun`
 * whatever it shows: marking it ready starts the run that judges it.
 */
export function ownVerdict({ checks, other, isDraft }) {
  if (isDraft) return { state: 'unrun', failed: [] };
  const failed = [...checks.failed, ...other.failed];
  if (failed.length > 0) return { state: 'red', failed };
  if (checks.state === 'green' && other.state === 'clear') return { state: 'green', failed };
  return { state: checks.pending.length + other.running.length > 0 ? 'running' : 'unrun', failed };
}

/**
 * The required contexts' result against the protection's own list. `SKIPPED` is not green: a
 * draft's jobs report skipped, which branch protection counts as satisfied, so a lander inheriting
 * that would merge an untested tree. `missing` and `pending` both wait.
 */
export function requiredCheckState({ rollup = [], requiredContexts = [] }) {
  const byName = latestByName(rollup);
  const pending = [];
  const failed = [];
  const missing = [];
  const skipped = [];
  for (const context of requiredContexts) {
    const run = byName.get(context);
    if (!run) {
      missing.push(context);
      continue;
    }
    const status = String(run.status ?? run.state ?? '').toUpperCase();
    const conclusion = String(run.conclusion ?? run.state ?? '').toUpperCase();
    if (status !== 'COMPLETED') {
      pending.push(context);
      continue;
    }
    if (conclusion === 'SUCCESS') continue;
    if (conclusion === 'SKIPPED') {
      skipped.push(context);
      continue;
    }
    failed.push({ name: context, conclusion, url: run.detailsUrl ?? run.targetUrl ?? null });
  }
  const unrun = [...missing, ...skipped];
  const state = failed.length > 0 ? 'failed' : pending.length + unrun.length > 0 ? 'waiting' : 'green';
  return { state, pending, failed, missing, skipped, unrun, neverRan: pending.length === 0 && unrun.length === requiredContexts.length };
}

/**
 * One read of a landing's own CI: `red` with the failed checks, `green`, `wait`, or `refire` once,
 * when nothing reported for `EMPTY_BEFORE_REFIRE` reads and nothing is in flight.
 */
export function ciStep({ checks, other, inFlight = false, emptyRollupObservations = 0, refires = 0 }) {
  if (checks.state === 'failed') return { action: 'red', failed: [...checks.failed, ...other.failed] };
  if (checks.neverRan && !inFlight && emptyRollupObservations >= EMPTY_BEFORE_REFIRE && refires < 1) return { action: 'refire' };
  if (checks.state === 'waiting') return { action: 'wait' };
  if (other.state === 'failed') return { action: 'red', failed: other.failed };
  return { action: other.state === 'running' ? 'wait' : 'green' };
}

/** Does workflow run `runId` still have a job queued or running in this rollup? */
export function runStillGoing(rollup = [], runId) {
  return rollup.some((run) => {
    const status = String(run?.status ?? run?.state ?? '').toUpperCase();
    return status !== 'COMPLETED' && String(run?.detailsUrl ?? run?.targetUrl ?? '').includes(`/actions/runs/${runId}/`);
  });
}

/** Is a workflow run for this head unfinished? Between two jobs nothing is in flight; an unreadable list may hide one. */
export function unfinishedRun(deps, sha) {
  const runs = deps.gh.listWorkflowRuns(sha);
  return !runs || runs.some((run) => run.status !== 'completed');
}

/** Is any check run for this head still queued or running? */
export function runInFlight(pr) {
  return (pr?.statusCheckRollup ?? []).some((run) => {
    const status = String(run?.status ?? run?.state ?? '').toUpperCase();
    return status === 'QUEUED' || status === 'IN_PROGRESS' || status === 'WAITING' || status === 'PENDING';
  });
}
