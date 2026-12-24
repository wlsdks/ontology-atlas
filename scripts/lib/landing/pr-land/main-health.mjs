/** What main's own runs say about its health: its post-merge checks, two of which hold every merge, and its whole browser runs. */

import { PLAN_JOB } from '../../../ci/rust-impact.mjs';
import { MACOS_JOBS } from './check-state.mjs';
import { neverAcquiredRunner, readsOtherJobs } from './workflow-runs.mjs';

/** How old main's newest macOS verdict may grow: GitHub started no schedule from 2026-10-30 to 2026-12-08. */
const MACOS_RUN_STALE_HOURS = 6;

export const MAIN_RUN_CHECKS = [
  {
    workflow: 'e2e.yml',
    name: 'whole browser run',
    // No landing lane runs a browser spec, so the newest whole run on main is where a screen defect a
    // merge brought in is announced, and the release browser gate refuses a stable release over it.
    // The nightly schedule starts it, and a landing starts one when the schedule has not for a day.
    events: ['schedule', 'workflow_dispatch'],
    wholeBrowserRun: true,
    red: 'merging continues, but a stable release of that commit cannot publish until the specs are fixed or quarantined with this run as evidence',
    idle: 'a screen defect merged since then is unknown, and a stable release cannot publish without a green whole run on its commit',
  },
  {
    workflow: 'acp-registry.yml',
    events: ['push'],
    name: 'post-merge ACP registry check',
    red: 'an agent adapter moved upstream, and release admission refuses it until the registry is refreshed and reviewed (`pnpm acp:registry:check` names what moved)',
    idle: 'an adapter that moved upstream since then is unknown until release admission',
  },
  {
    // A push reuses the verdict of a run that passed on the same tree, or runs its affected lanes.
    workflow: 'checks.yml',
    events: ['push'],
    name: 'post-merge Checks run',
    red: 'nothing merges until it is repaired (`pnpm pr:land <n> --repairs-main`) or a run started after it failed is green',
    idle: null,
    holdsMerges: true,
  },
  {
    // It runs only after a merge that touches what the Windows build is made from, so an old green
    // run is not a stall. A release reads this verdict on its commit instead of testing the Rust again.
    workflow: 'windows-beta-check.yml',
    events: ['push'],
    name: 'post-merge Windows x64 Beta Check',
    // On a push every Rust job starts; one its plan leaves idle only refreshes main's Rust cache.
    planJob: PLAN_JOB,
    red: 'the Rust tests or lint on Windows or macOS are red on main, and a release of that commit is refused until they pass, and so is every merge but the repair (`pnpm pr:land <n> --repairs-main`)',
    idle: null,
    holdsMerges: true,
  },
  {
    // Pull requests and pushes leave the macOS Rust jobs to this run (`rust-impact.mjs`). A manual
    // run tests every crate on every system, so it speaks for macOS too.
    workflow: 'windows-beta-check.yml',
    events: ['schedule', 'workflow_dispatch'],
    name: 'hourly macOS Rust run',
    planJob: PLAN_JOB,
    red: 'main is red on macOS or in its dependency audit, and pull requests do not check macOS, so fix it before other work',
    idle: 'a macOS defect merged since then is unknown',
    unread: 'what macOS makes of main is unknown',
    staleHours: MACOS_RUN_STALE_HOURS,
    macosRun: true,
  },
  {
    // A push starts a macOS job only for a change that needs one, so a later green push may have
    // checked none, or other crates: only a run of every crate, or this one rerun, settles it. The
    // merge that waived a macOS job no runner took leaves it to this push.
    workflow: 'windows-beta-check.yml',
    events: ['push', 'schedule', 'workflow_dispatch'],
    name: 'macOS part of a merge',
    red: 'no run of every Rust crate has passed since, so main may still be red on macOS; fix it, then `gh workflow run windows-beta-check.yml --ref main` settles it',
    idle: null,
    macosDebt: true,
  },
];
const MAIN_RUN_STALE_HOURS = 48;

/** A reader verdict: main's latest browser runs finished, but none of them ran the whole suite. */
export const NO_FULL_RUN = 'no-full-run';
/** A reader verdict: main's latest runs were read and none of the events asked for is among them. */
export const NO_RUN = 'no-run';

/**
 * The jobs of a red run that never ran because no runner took them, when those are all of its red:
 * the names of the ones with something to check, so `[]` when its plan (`idleJobs`) left each of
 * them idle. Null when a job that ran failed, or when no job explains the red. A job that only reads
 * the others' results, as `Required checks` does, is no red of its own.
 *
 * @param {{ jobs: Array<{ name: string, status: string, conclusion: string | null, runner_name?: string | null, steps?: number }>, idleJobs?: string[] }} input
 */
export function unrunJobs({ jobs, idleJobs = [] }) {
  const red = jobs.filter((job) => job.conclusion !== 'success' && job.conclusion !== 'skipped' && !readsOtherJobs(job));
  if (red.length === 0 || !red.every(neverAcquiredRunner)) return null;
  const idle = new Set(idleJobs);
  return red.map((job) => job.name).filter((name) => !idle.has(name));
}

/**
 * The run that says whether `main` holds merges, among push `rows`, newest first. A red run counts
 * until its own rerun passes or a push run created after its first attempt ended does: a run created
 * earlier may have planned only its own difference, and a later failed rerun undoes no repair. Red
 * is a job that failed on any attempt, or was cut off; not one that no runner took or that a person
 * cancelled (`cancelledByPerson`), nor one that only read others. Without a red run it is the newest
 * one with a verdict, and `null` when none has one that can be read.
 */
export function holdingRun({ rows, jobsOf, cancelledByPerson }) {
  const liftedAfter = (end) => rows.some((row) => row.conclusion === 'success' && Date.parse(row.createdAt) > end);
  let verdict = null;
  let unread = null;
  for (const row of rows) {
    if (row.conclusion === 'success') {
      verdict ??= row;
      continue;
    }
    const rerun = row.attempt > 1;
    if (!rerun && (!row.conclusion || liftedAfter(Date.parse(row.updatedAt)))) continue;
    const jobs = jobsOf(row.databaseId, { everyAttempt: rerun });
    if (!jobs) {
      unread ??= row;
      continue;
    }
    if (rerun && liftedAfter(Math.max(...jobs.filter((job) => job.run_attempt === 1).map((job) => Date.parse(job.completed_at))))) continue;
    const failed = jobs.filter((job) => job.status === 'completed' && !['success', 'skipped'].includes(job.conclusion)
      && !neverAcquiredRunner(job) && !readsOtherJobs(job) && !(job.conclusion === 'cancelled' && cancelledByPerson(job.id)));
    const ended = row.conclusion && row.conclusion !== 'cancelled';
    // A run that failed with no job to show for it could not start its workflow file.
    if (failed.length > 0 || (ended && !jobs.some(neverAcquiredRunner))) {
      return { ...row, conclusion: 'failure', failedJobs: [...new Set(failed.map((job) => job.name))], ...(row.conclusion ? {} : { rerunning: true }) };
    }
    if (ended) verdict ??= row;
  }
  if (!unread) return verdict;
  return unread.conclusion && unread.conclusion !== 'cancelled' ? unread : null;
}

/**
 * The newest push run whose macOS jobs failed or never got a runner, with those that only never ran
 * as `unrunJobs`; `null` once a newer hourly or manual run, which checks every crate, passed, and
 * when a run's jobs cannot be read. `rows` are finished and unfinished runs, newest first.
 */
export function macosDebt({ rows, jobsOf }) {
  for (const row of rows) {
    if (row.event !== 'push') {
      if (row.conclusion === 'success') return null;
      continue;
    }
    if (!['failure', 'cancelled'].includes(row.conclusion)) continue;
    const jobs = jobsOf(row.databaseId);
    if (!jobs) return null;
    const red = jobs.filter((job) => MACOS_JOBS.has(job.name) && !['success', 'skipped'].includes(job.conclusion));
    if (red.length === 0) continue;
    return { ...row, conclusion: 'failure', ...(red.every(neverAcquiredRunner) ? { unrunJobs: red.map((job) => job.name) } : {}) };
  }
  return null;
}

export function describeMainRun(check, run, nowMs = Date.now()) {
  if (!run) return null;
  if (run.conclusion === NO_RUN) return check.unread ? `no ${check.name} is among main's latest runs, so ${check.unread}` : null;
  const day = String(run.createdAt ?? '').slice(0, 10);
  if (run.conclusion === NO_FULL_RUN) {
    return `main's latest ${run.examined} browser suite runs did not run the whole suite (newest: ${run.url}), so a red spec would not show here`;
  }
  if (run.conclusion === 'failure' && run.unrunJobs?.length > 0) {
    const them = run.unrunJobs.length === 1 ? 'it' : 'them';
    return `the ${check.name} on main did not run ${run.unrunJobs.join(', ')} on ${day} (${run.url}): no runner took ${them}, so nothing there passed or failed; rerun ${them} with \`gh run rerun ${run.databaseId} --failed\``;
  }
  // `unrunJobs` empty: every job no runner took was idle, so each check its plan asked for passed.
  if (run.conclusion === 'failure' && !Array.isArray(run.unrunJobs)) {
    const specs = Array.isArray(run.failingSpecs) && run.failingSpecs.length > 0
      ? `: ${run.failingSpecs.length > 6 ? `${run.failingSpecs.slice(0, 6).join(', ')} and ${run.failingSpecs.length - 6} more` : run.failingSpecs.join(', ')}`
      : check.wholeBrowserRun ? ', with no failing spec annotated (open the run)' : '';
    return `the ${check.name} on main failed on ${day} (${run.url})${specs}; ${check.red}`;
  }
  const ageHours = (nowMs - Date.parse(run.createdAt)) / 3_600_000;
  if (check.idle && ageHours > (check.staleHours ?? MAIN_RUN_STALE_HOURS)) return `the last ${check.name} on main is from ${day}; ${check.idle}`;
  return null;
}

/** The `run-name` `e2e.yml` gives a dispatch with no `plan_from`: a run of every journey spec. */
export const WHOLE_RUN_TITLE = 'Browser suite: whole run';

/**
 * What a finished run on main proves about the browser suite, from its timing artifacts, which
 * carry the plan's mode (`playwright-timings-<mode>-<shard>`). `full`: the whole suite ran.
 * `partial`: it ran only a change's plan (smoke or targeted timings, or a run from before the mode
 * was named). A green run that uploaded none executed nothing; a red one that uploaded none failed
 * before its specs and still counts, so a broken build on main is not hidden behind a green run.
 */
export function fullBrowserRunKind(conclusion, artifactNames) {
  const timings = artifactNames.filter((name) => name.startsWith('playwright-timings-'));
  if (timings.some((name) => name.startsWith('playwright-timings-full-'))) return 'full';
  if (timings.length > 0) return 'partial';
  return conclusion === 'failure' ? 'full' : 'empty';
}

/**
 * What holds every merge: `red`, each check on main with a red run nothing has lifted
 * (`holdingRun`), with the jobs that failed, and `unread`, the names of those with no verdict that
 * could be read. `green` when every check passed.
 */
export function redOnMain(deps) {
  const found = { red: [], unread: [], green: true };
  for (const check of MAIN_RUN_CHECKS.filter((row) => row.holdsMerges)) {
    const run = readCheckRun(deps, check);
    found.green &&= run?.conclusion === 'success';
    if (!run || (run.conclusion === 'failure' && !run.unrunJobs && !run.failedJobs)) found.unread.push(check.name);
    else if (run.failedJobs) found.red.push({ ...run, name: check.name });
  }
  return found;
}

/** One line per red or stalled check on main. */
export function mainHealthWarnings(deps) {
  const named = new Set();
  return MAIN_RUN_CHECKS.flatMap((check) => {
    const run = readCheckRun(deps, check);
    const line = describeMainRun(check, run, deps.now());
    // The newest push run and its macOS part may be one red run: one line names it.
    if (!line || (run.url && named.has(run.url))) return [];
    named.add(run.url);
    return [line];
  });
}

/** One reader for every check on main, limited to the events whose runs speak for it. */
function readCheckRun(deps, check) {
  return deps.gh.readMainRun?.(check.workflow, check.events, { fullBrowser: Boolean(check.wholeBrowserRun), planJob: check.planJob, macosRun: Boolean(check.macosRun), macosDebt: Boolean(check.macosDebt), holdsMerges: Boolean(check.holdsMerges) }) ?? null;
}

/** How old main's newest whole browser run may grow before a landing starts one: GitHub may skip a nightly schedule. */
const WHOLE_RUN_EVERY_MS = 24 * 60 * 60_000;

/** Whether a landing should start a whole browser run on main: none in flight, and none started within a day. */
export function wholeRunDue({ newest, inFlight, nowMs }) {
  if (inFlight) return false;
  return !newest || nowMs - Date.parse(newest.createdAt) >= WHOLE_RUN_EVERY_MS;
}

/**
 * Starts a run of every Rust crate on main when no hourly or manual run started there for hours. It
 * reads when runs started, not how they ended: a run that hangs or is cut off must not make every
 * landing start another.
 */
export function startMacosRunIfDue(deps) {
  const { staleHours } = MAIN_RUN_CHECKS.find((row) => row.macosRun);
  const startedAt = deps.gh.newestMacosRunStart?.();
  if (startedAt === null || startedAt === undefined) return false;
  if (deps.now() - startedAt < staleHours * 3_600_000) return false;
  if (!deps.gh.startMacosRun?.()) return false;
  deps.log(`started a run of every Rust crate on main: no hourly run started there for ${staleHours} hours`);
  return true;
}

/** Starts a whole browser run on main when one is due; a failure to read or start leaves it to the schedule. */
export function startWholeRunIfDue(deps) {
  const check = MAIN_RUN_CHECKS.find((row) => row.wholeBrowserRun);
  const inFlight = deps.gh.wholeBrowserRunInFlight?.();
  if (inFlight === null || inFlight === undefined) return false;
  if (!wholeRunDue({ newest: readCheckRun(deps, check), inFlight, nowMs: deps.now() })) return false;
  if (!deps.gh.startWholeBrowserRun?.()) return false;
  deps.log('started a whole browser run on main: the newest is over a day old, so a stale spec surfaces before a release');
  return true;
}
