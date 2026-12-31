/** What main's own runs say about its health: its hourly checks, two of which hold every merge, and its whole browser runs. */

import { MAIN_EVENT } from '../../../ci/plan-base.mjs';
import { neverAcquiredRunner, readsOtherJobs } from './workflow-runs.mjs';

/** How old main's newest whole Rust run may grow: GitHub started no schedule from 2026-10-30 to 2026-12-08. */
const WHOLE_RUST_RUN_STALE_HOURS = 6;

/**
 * How long a whole run of main may stay red before what broke it is reverted. A pull request waits for
 * its short checks alone, so main's whole runs are where the rest shows, and main without a repair is
 * a main no release can be cut from: from 2026-12-24 to 31 its whole Rust run was red 44 % of the time.
 */
export const REPAIR_HOURS = 2;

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
    // It covers every merge since the last green one, or reuses the verdict of a run on the same tree.
    workflow: 'checks.yml',
    events: [MAIN_EVENT],
    name: 'post-merge Checks run',
    red: 'nothing merges until it is repaired (`pnpm pr:land <n> --repairs-main`) or a later run is green',
    idle: null,
    holdsMerges: true,
  },
  {
    // The audit, the formatting and the portable crates the merges since the last green run reach.
    workflow: 'windows-beta-check.yml',
    events: [MAIN_EVENT],
    name: 'post-merge Rust run',
    red: 'nothing merges until it is repaired (`pnpm pr:land <n> --repairs-main`) or a later run is green',
    idle: null,
    holdsMerges: true,
  },
  {
    // Windows and the app on Linux: a pull request only lints them, and macOS waits for a release (`rust-impact.mjs`).
    workflow: 'windows-beta-check.yml',
    events: ['schedule', 'workflow_dispatch'],
    name: 'whole Rust run',
    red: 'merging continues, but a release is refused until a whole run of its tree is green, and no pull request runs its tests, so repair it before other work',
    idle: 'a defect of Windows or the app on Linux merged since then is unknown',
    unread: 'what Windows and Linux make of main is unknown',
    staleHours: WHOLE_RUST_RUN_STALE_HOURS,
    wholeRustRun: true,
  },
  {
    // Once a day; no pull request or push starts it. It is red while the code scanning page lists a finding.
    workflow: 'codeql.yml',
    events: ['schedule', 'workflow_dispatch'],
    name: 'daily CodeQL scan',
    red: 'merging continues, but a finding is open or the scan did not finish: open the run, then the code scanning page',
    idle: 'a weakness in a workflow file merged since then is unknown (`gh workflow run codeql.yml` looks now)',
    unread: 'weaknesses in the workflow files are unknown (`gh workflow run codeql.yml` looks now)',
  },
  // A bot starts the next two, so GitHub mails nobody when one fails.
  {
    workflow: 'dependency-audit.yml',
    events: [MAIN_EVENT],
    name: 'hourly dependency audit',
    red: 'merging continues, but a shipped package has a high advisory or the audit could not run: open the run',
    idle: 'an advisory published since then is unknown (`gh workflow run dependency-audit.yml` looks now)',
  },
  {
    // `pnpm pr:land` starts it by hand for the facts of a release.
    workflow: 'deploy-pages.yml',
    events: [MAIN_EVENT, 'workflow_dispatch'],
    name: 'website deploy',
    red: 'merging continues, but the website may still show an older main: open the run, then `gh workflow run deploy-pages.yml --ref main`',
    idle: null,
  },
];
const MAIN_RUN_STALE_HOURS = 48;

/** A reader verdict: main's latest browser runs finished, but none of them ran the whole suite. */
export const NO_FULL_RUN = 'no-full-run';
/** A reader verdict: main's latest runs were read and none of the events asked for is among them. */
export const NO_RUN = 'no-run';

/**
 * The names of a red run's jobs that never ran because no runner took them, when those are all of its
 * red. Null when a job that ran failed, or when no job explains the red. A job that only reads the
 * others' results, as `Required checks` does, is no red of its own.
 *
 * @param {{ jobs: Array<{ name: string, status: string, conclusion: string | null, runner_name?: string | null, steps?: number }> }} input
 */
export function unrunJobs({ jobs }) {
  const red = jobs.filter((job) => job.conclusion !== 'success' && job.conclusion !== 'skipped' && !readsOtherJobs(job));
  return red.length > 0 && red.every(neverAcquiredRunner) ? red.map((job) => job.name) : null;
}

/** How many merges a red whole Rust run names before it counts the rest. */
const NAMED_MERGES = 8;

/** What merged between main's last green whole Rust run and the red one; `''` for a run that carries neither. */
function sinceLastGreen({ lastGreen, merges }) {
  if (lastGreen === undefined) return '';
  if (lastGreen === null) return '; no green one is among main\'s latest runs';
  const range = `${lastGreen.slice(0, 9)}, the last green one`;
  if (!merges) return `; what merged since ${range}, could not be read`;
  if (merges.length === 0) return `; nothing merged since ${range}, so look at the runner before the code`;
  const more = merges.length > NAMED_MERGES ? ` and ${merges.length - NAMED_MERGES} more` : '';
  return `; merged since ${range}: ${merges.slice(-NAMED_MERGES).reverse().join('; ')}${more}`;
}

/**
 * The run that says whether `main` holds merges, among main's own `rows`, newest first. A red run counts
 * until its own rerun passes or a run created after it does whose commit contains its commit
 * (`contains`). Such a run planned from the last green commit, which the red one is not, so it
 * covered the red one's merges, even when it was created before the red ended; and a later failed
 * rerun undoes no repair. Red
 * is a job that failed on any attempt, or was cut off; not one that no runner took or that a person
 * cancelled (`cancelledByPerson`), nor one that only read others. Without a red run it is the newest
 * one with a verdict, and `null` when none has one that can be read.
 */
export function holdingRun({ rows, jobsOf, cancelledByPerson, contains }) {
  const lifted = (red) => rows.some((row) => row.conclusion === 'success' && Date.parse(row.createdAt) > Date.parse(red.createdAt)
    && contains(red.headSha, row.headSha));
  let verdict = null;
  let unread = null;
  for (const row of rows) {
    if (row.conclusion === 'success') {
      verdict ??= row;
      continue;
    }
    const rerun = row.attempt > 1;
    if ((!rerun && !row.conclusion) || lifted(row)) continue;
    const jobs = jobsOf(row.databaseId, { everyAttempt: rerun });
    if (!jobs) {
      unread ??= row;
      continue;
    }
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

/** By when a whole run that has been red since `redSince` is repaired, or that the time for it is over. `''` for any other run. */
function repairTime({ redSince }, nowMs) {
  const since = Date.parse(redSince ?? '');
  if (!Number.isFinite(since)) return '';
  const hours = Math.floor((nowMs - since) / 3_600_000);
  if (hours >= REPAIR_HOURS) return `; red for ${hours} hours, and ${REPAIR_HOURS} are the limit: revert the merge that broke it (\`git revert -m 1 <merge>\` in a pull request of its own) and repair it on a branch`;
  return `; not repaired by ${new Date(since + REPAIR_HOURS * 3_600_000).toISOString().slice(11, 16)} UTC, the merge that broke it is reverted`;
}

export function describeMainRun(check, run, nowMs = Date.now()) {
  if (!run) return null;
  if (run.conclusion === NO_RUN) return check.unread ? `no ${check.name} is among main's latest runs, so ${check.unread}` : null;
  const day = String(run.createdAt ?? '').slice(0, 10);
  if (run.conclusion === NO_FULL_RUN) {
    return `main's latest ${run.examined} browser suite runs did not run the whole suite (newest: ${run.url}), so a red spec would not show here`;
  }
  if (run.conclusion === 'failure' && run.unrunJobs) {
    const them = run.unrunJobs.length === 1 ? 'it' : 'them';
    return `the ${check.name} on main did not run ${run.unrunJobs.join(', ')} on ${day} (${run.url}): no runner took ${them}, so nothing there passed or failed; rerun ${them} with \`gh run rerun ${run.databaseId} --failed\``;
  }
  if (run.conclusion === 'failure') {
    const specs = Array.isArray(run.failingSpecs) && run.failingSpecs.length > 0
      ? `: ${run.failingSpecs.length > 6 ? `${run.failingSpecs.slice(0, 6).join(', ')} and ${run.failingSpecs.length - 6} more` : run.failingSpecs.join(', ')}`
      : check.wholeBrowserRun ? ', with no failing spec annotated (open the run)'
        : check.wholeRustRun && run.failedJobs?.length > 0 ? ` in ${run.failedJobs.join(', ')}` : '';
    return `the ${check.name} on main failed on ${day} (${run.url})${specs}; ${check.red}${repairTime(run, nowMs)}${sinceLastGreen(run)}`;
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
 * could be read. `green` is the commit every one of them passed on, or `null`.
 */
export function redOnMain(deps) {
  const found = { red: [], unread: [], green: null };
  const passed = new Set();
  for (const check of MAIN_RUN_CHECKS.filter((row) => row.holdsMerges)) {
    const run = readCheckRun(deps, check);
    passed.add(run?.conclusion === 'success' ? run.headSha : null);
    if (!run || (run.conclusion === 'failure' && !run.unrunJobs && !run.failedJobs)) found.unread.push(check.name);
    else if (run.failedJobs) found.red.push({ ...run, name: check.name });
  }
  if (passed.size === 1) [found.green] = passed;
  return found;
}

const MAIN_CHECKS_WORKFLOW = 'main-checks.yml';
const START_MAIN_CHECKS = `\`gh workflow run ${MAIN_CHECKS_WORKFLOW} --ref main -f now=true\``;
/** How old the newest start may be under an unchecked head before it is told: a landing starts one hourly, GitHub's schedule late or never. */
const UNCHECKED_HOURS = 2;
/** A merge of some minutes ago is no finding: its landing is asking for the checks, or GitHub is listing them. */
const NEW_HEAD_MINUTES = 15;

/**
 * Main's head and which of the checks that hold merges have no run on it, each with when its newest
 * run started; `null` when GitHub cannot tell. A run still going counts, a cancelled one does not.
 */
function runsOfHead(deps) {
  const head = deps.gh.readMainHead?.();
  if (!head) return null;
  const checks = MAIN_RUN_CHECKS.filter((row) => row.holdsMerges).map(({ name, workflow }) => ({ name, newest: deps.gh.newestMainChecks?.(workflow) }));
  if (checks.some(({ newest }) => !newest)) return null;
  const missing = checks.filter(({ newest }) => newest.headSha !== head.sha);
  return { head, missing, none: missing.length === checks.length };
}

/** That checks of main's head are missing though a start was due long ago, or `null`. */
function describeUncheckedHead(deps) {
  const found = runsOfHead(deps);
  if (!found || deps.now() - found.head.at < NEW_HEAD_MINUTES * 60_000) return null;
  const late = found.missing.filter(({ newest }) => deps.now() - newest.startedAt >= UNCHECKED_HOURS * 3_600_000);
  if (late.length === 0) return null;
  const newest = Math.max(...late.map((check) => check.newest.startedAt));
  const since = newest ? `the newest started ${Math.floor((deps.now() - newest) / 3_600_000)} hours ago` : 'none is listed for any commit';
  return `main's head ${found.head.sha.slice(0, 9)} has no ${late.map(({ name }) => name).join(' and no ')}, and ${since}; start them: ${START_MAIN_CHECKS}`;
}

/**
 * Starts main's checks within the hour when merges wait for a verdict on a head that has no run.
 * Returns what to tell, or `null` when the head has its runs. Every waiting landing may call it: one
 * that comes later finds the run, and of several at once `main-checks.yml` starts one.
 */
export function startChecksOfHead(deps) {
  const found = runsOfHead(deps);
  if (!found) return `Whether main's head is being checked could not be read; if it is not: ${START_MAIN_CHECKS}`;
  if (found.missing.length === 0) return null;
  const head = `main@${found.head.sha.slice(0, 9)}`;
  // Its other checks started, so the same start would likely miss this one again, once for each landing.
  if (!found.none) return `${head} has no ${found.missing.map(({ name }) => name).join(' and no ')}, though its other checks started; once those end: ${START_MAIN_CHECKS}`;
  if (deps.gh.startOnMain(MAIN_CHECKS_WORKFLOW, ['now=true'])) return `No run had checked ${head}, so its checks were asked for now.`;
  return `No run has checked ${head} and its checks could not be started; start them: ${START_MAIN_CHECKS}`;
}

/** One line per red or stalled check on main, and one for a head nothing has checked. */
export function mainHealthWarnings(deps) {
  return [...MAIN_RUN_CHECKS.map((check) => describeMainRun(check, readCheckRun(deps, check), deps.now())), describeUncheckedHead(deps)].filter(Boolean);
}

/** One reader for every check on main, limited to the events whose runs speak for it. */
function readCheckRun(deps, check) {
  return deps.gh.readMainRun?.(check.workflow, check.events, { fullBrowser: Boolean(check.wholeBrowserRun), wholeRustRun: Boolean(check.wholeRustRun), holdsMerges: Boolean(check.holdsMerges) }) ?? null;
}

/** How old main's newest whole browser run may grow before a landing starts one: GitHub may skip a nightly schedule. */
const WHOLE_RUN_EVERY_MS = 24 * 60 * 60_000;

/** Whether a landing should start a whole browser run on main: none in flight, and none started within a day. */
export function wholeRunDue({ newest, inFlight, nowMs }) {
  if (inFlight) return false;
  return !newest || nowMs - Date.parse(newest.createdAt) >= WHOLE_RUN_EVERY_MS;
}

/**
 * Starts `what` on main when none started there for `everyHours`. `startedAt` is when the newest one
 * started, in ms, 0 for none and `null` when unreadable, which starts nothing. It asks when runs
 * started, not how they ended: one that hangs or is cut off must not make every landing start another.
 */
function startRunIfDue(deps, { what, everyHours, startedAt, start }) {
  if (startedAt === null || startedAt === undefined) return false;
  if (deps.now() - startedAt < everyHours * 3_600_000) return false;
  if (!start()) return false;
  deps.log(`started ${what} on main: none started there for ${everyHours === 1 ? 'an hour' : `${everyHours} hours`}`);
  return true;
}

export function startWholeRustRunIfDue(deps) {
  return startRunIfDue(deps, {
    what: 'a whole Rust run',
    everyHours: MAIN_RUN_CHECKS.find((row) => row.wholeRustRun).staleHours,
    startedAt: deps.gh.newestWholeRustRunStart?.(),
    start: () => deps.gh.startOnMain('windows-beta-check.yml'),
  });
}

/** Starts both whole runs of main now, for a merge that brought more than its short checks looked at. */
export function startWholeRuns(deps) {
  for (const [what, workflow, start] of [
    ['a whole Rust run', 'windows-beta-check.yml', () => deps.gh.startOnMain('windows-beta-check.yml')],
    ['a whole browser run', 'e2e.yml', () => deps.gh.startWholeBrowserRun()],
  ]) {
    if (start()) deps.log(`started ${what} on main: an integration branch merged on its required checks alone`);
    else deps.error(`warning: ${what} could not be started on main, and an integration branch just merged; start it: \`gh workflow run ${workflow} --ref main\``);
  }
}

/** Main's own checks run at most this often, for every merge since; `main-checks.yml` holds the same hour. */
const MAIN_CHECKS_EVERY_HOURS = 1;

/** Starts main's own checks when they are due, and at once for a repair, which every other landing waits for. */
export function startMainChecks(deps, { repair = false } = {}) {
  if (!repair) {
    return startRunIfDue(deps, {
      what: 'the checks of every merge since the last ones',
      everyHours: MAIN_CHECKS_EVERY_HOURS,
      startedAt: deps.gh.newestMainChecks?.()?.startedAt,
      start: () => deps.gh.startOnMain(MAIN_CHECKS_WORKFLOW),
    });
  }
  const started = deps.gh.startOnMain(MAIN_CHECKS_WORKFLOW, ['now=true']);
  if (started) deps.log("started main's checks at once: every other landing waits for the repair's verdict");
  else deps.error(`warning: main's checks could not be started, and every other landing waits for them; start them: ${START_MAIN_CHECKS}`);
  return started;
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
