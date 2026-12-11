/** What main's own runs say about its health: its post-merge checks and whole browser runs, never a landing gate. */

export const MAIN_RUN_CHECKS = [
  {
    workflow: 'e2e.yml',
    name: 'whole browser run',
    // No landing lane runs a browser spec, so the newest whole run on main is where a screen defect a
    // merge brought in is announced, and the release browser gate refuses a stable release over it.
    // A dispatch starts it now; runs from the retired schedule still count until a newer one exists.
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
    // A train runs only what its change can affect; the merged tree's push runs the full set.
    workflow: 'checks.yml',
    events: ['push'],
    name: 'post-merge full Checks run',
    red: 'a suite the pre-merge plan left out is red on main, and every train inherits it until someone fixes it',
    idle: null,
  },
  {
    // It runs only after a merge that touches what the Windows build is made from, so an old green
    // run is not a stall. A release reads this verdict on its commit instead of testing the Rust again.
    workflow: 'windows-beta-check.yml',
    events: ['push'],
    name: 'post-merge Windows x64 Beta Check',
    red: 'the Rust tests or lint on Windows or macOS are red on main, and a release of that commit is refused until they pass',
    idle: null,
  },
];
const MAIN_RUN_STALE_HOURS = 48;

/** A reader verdict: main's latest browser runs finished, but none of them ran the whole suite. */
export const NO_FULL_RUN = 'no-full-run';

export function describeMainRun(check, run, nowMs = Date.now()) {
  if (!run) return null;
  const day = String(run.createdAt ?? '').slice(0, 10);
  if (run.conclusion === NO_FULL_RUN) {
    return `main's latest ${run.examined} browser suite runs did not run the whole suite (newest: ${run.url}), so a red spec would not show here`;
  }
  if (run.conclusion === 'failure') {
    const specs = Array.isArray(run.failingSpecs) && run.failingSpecs.length > 0
      ? `: ${run.failingSpecs.length > 6 ? `${run.failingSpecs.slice(0, 6).join(', ')} and ${run.failingSpecs.length - 6} more` : run.failingSpecs.join(', ')}`
      : check.wholeBrowserRun ? ', with no failing spec annotated (open the run)' : '';
    return `the ${check.name} on main failed on ${day} (${run.url})${specs}; ${check.red}`;
  }
  const ageHours = (nowMs - Date.parse(run.createdAt)) / 3_600_000;
  if (check.idle && ageHours > MAIN_RUN_STALE_HOURS) return `the last ${check.name} on main is from ${day}; ${check.idle}`;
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

/** One line per red or stalled check on main; reading them never blocks a landing. */
export function mainHealthWarnings(deps) {
  return MAIN_RUN_CHECKS
    .map((check) => describeMainRun(check, readCheckRun(deps, check), deps.now()))
    .filter(Boolean);
}

/** One reader for every check on main, limited to the events whose runs speak for it. */
function readCheckRun(deps, check) {
  return deps.gh.readMainRun?.(check.workflow, check.events, { fullBrowser: Boolean(check.wholeBrowserRun) }) ?? null;
}

/** The red whole browser run on main, for the body of the train being cut. */
export function mainBrowserNotes(deps) {
  const check = MAIN_RUN_CHECKS.find((row) => row.wholeBrowserRun);
  const run = readCheckRun(deps, check);
  return run?.conclusion === 'failure' ? [describeMainRun(check, run, deps.now())] : [];
}
