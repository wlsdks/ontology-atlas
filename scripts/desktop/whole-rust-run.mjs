/**
 * What makes a run of `windows-beta-check.yml` a whole one. A green conclusion alone does not say it:
 * a run may have left jobs out, as the hourly macOS runs before 2026-12-24 did. It sits here because
 * the release job checks out only this folder and `scripts/desktop-release`.
 */

/** The job that tests the portable crates, by its `name:`: the one Rust test a pull request starts. */
export const PORTABLE_JOB = "Test portable Rust crates on Linux";
/** The jobs no pull request starts, by their `name:`: a whole run starts all, a run by hand those of the systems it names. */
export const JOBS_OF_SYSTEM = Object.freeze({
  windows: ["Compare the MCP program with the goldens on Windows", "Lint Rust on Windows", "Build the Rust tests on Windows", ...[1, 2, 3, 4].map((part) => `Test Rust on Windows (${part}/4)`)],
  macos: ["Lint Rust on macOS", "Test Rust on macOS"],
  linux: ["Check and lint the app on Linux"],
});
export const WHOLE_RUN_JOBS = Object.freeze(Object.values(JOBS_OF_SYSTEM).flat());
/**
 * What a run of `main` checks. macOS is left to the release's own run: its runners are the scarcest, and
 * the computer this repository is written on is a Mac, where a change's Rust tests run before a merge.
 */
export const SYSTEMS_OF_MAIN = Object.freeze(["windows", "linux"]);
const EVERY_SYSTEM = Object.freeze(Object.keys(JOBS_OF_SYSTEM));
export const WHOLE_RUN_EVENTS = Object.freeze(["schedule", "workflow_dispatch"]);

/** Whether the jobs of `systems`, and the portable tests, all passed. */
export const passedJobsOf = (jobs, systems) =>
  [PORTABLE_JOB, ...systems.flatMap((system) => JOBS_OF_SYSTEM[system])].every((name) => jobs.some((job) => job.name === name && job.conclusion === "success"));

/**
 * The run that did every job of a whole run for run `id`: itself, or the one it reused, which the
 * plan job names in a step (`Reuse run <id>`). `null` when there is none.
 *
 * @param {number} id
 * @param {(id: number) => Array<{ name: string, conclusion: string, steps?: Array<{ name: string }> }>} jobsOf throws when GitHub cannot be read
 * @param {readonly string[]} [systems] those a whole run has to have checked: a release needs every one
 * @returns {number | null}
 */
export function wholeRunBehind(id, jobsOf, systems = EVERY_SYSTEM) {
  const jobs = jobsOf(id);
  if (passedJobsOf(jobs, systems)) return id;
  const named = jobs.flatMap((job) => job.steps ?? []).map((step) => /^Reuse run (\d+)$/.exec(step.name)?.[1]).find(Boolean);
  return named && passedJobsOf(jobsOf(Number(named)), systems) ? Number(named) : null;
}

/** How the title of a run by hand begins when it checks only some systems, or was refused (`run-name:` of the workflow). */
export const PARTIAL_RUN_TITLE = "Rust Checks of ";

/**
 * Whether `run` speaks for a whole run: one still going or red does, a green one only with every job
 * behind it, and one titled as partial never. The run needs its `displayTitle`.
 */
export const countsAsWhole = (run, jobsOf, systems = EVERY_SYSTEM) =>
  WHOLE_RUN_EVENTS.includes(run?.event) && !run.displayTitle?.startsWith(PARTIAL_RUN_TITLE) && (run.conclusion !== "success" || wholeRunBehind(run.databaseId, jobsOf, systems) !== null);
