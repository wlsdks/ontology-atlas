/**
 * Which systems a run of `windows-beta-check.yml` speaks for. A green conclusion alone does not say it,
 * since a run may have left jobs out. It sits here because the release job checks out only this folder
 * and `scripts/desktop-release`.
 */

/** The job that tests the portable crates, by its `name:`: the only Rust tests a pull request starts. */
export const PORTABLE_JOB = "Test portable Rust crates on Linux";
/**
 * The jobs of a whole run, by their `name:`: a run by hand starts those of the systems it names. A pull request
 * starts two of them, the lint on Windows and the app on Linux, for its changed crates and without their
 * tests, so its event never speaks for a system (`WHOLE_RUN_EVENTS`).
 */
export const JOBS_OF_SYSTEM = Object.freeze({
  windows: ["Compare the MCP program with the goldens on Windows", "Lint Rust on Windows", "Build the Rust tests on Windows", ...[1, 2, 3, 4].map((part) => `Test Rust on Windows (${part}/4)`)],
  macos: ["Lint and test Rust on macOS"],
  linux: ["Check and lint the app on Linux"],
});
export const WHOLE_RUN_JOBS = Object.freeze(Object.values(JOBS_OF_SYSTEM).flat());
/**
 * What a run of `main` checks. macOS is left to the release's own run: its runners are the scarcest, and
 * the computer this repository is written on is a Mac, where a change's Rust tests run before a merge.
 */
export const SYSTEMS_OF_MAIN = Object.freeze(["windows", "linux"]);
export const WHOLE_RUN_EVENTS = Object.freeze(["schedule", "workflow_dispatch"]);

/** Whether the jobs of `systems` all passed; the portable crates are tested on Linux. */
const passedJobsOf = (jobs, systems) =>
  [...(systems.includes("linux") ? [PORTABLE_JOB] : []), ...systems.flatMap((system) => JOBS_OF_SYSTEM[system])]
    .every((name) => jobs.some((job) => job.name === name && job.conclusion === "success"));

/**
 * The run that did every job of `systems` for run `id`: itself, or the one it reused, which the
 * plan job names in a step (`Reuse run <id>`). `null` when there is none.
 *
 * @param {number} id
 * @param {(id: number) => Array<{ name: string, conclusion: string, steps?: Array<{ name: string }> }>} jobsOf throws when GitHub cannot be read
 * @param {readonly string[]} systems
 * @returns {number | null}
 */
export function runBehind(id, jobsOf, systems) {
  const jobs = jobsOf(id);
  if (passedJobsOf(jobs, systems)) return id;
  const named = jobs.flatMap((job) => job.steps ?? []).map((step) => /^Reuse run (\d+)$/.exec(step.name)?.[1]).find(Boolean);
  return named && passedJobsOf(jobsOf(Number(named)), systems) ? Number(named) : null;
}

/** How the title of a run by hand begins; the systems it checks follow (`run-name:` of the workflow). */
export const NAMED_RUN_TITLE = "Rust Checks of ";

/** Whether a run was started to check `systems`, by its title. One of `main` has none and checks `SYSTEMS_OF_MAIN`. */
function isMeantFor(title, systems) {
  const named = title?.startsWith(NAMED_RUN_TITLE) ? title.slice(NAMED_RUN_TITLE.length).split(/\s+/) : SYSTEMS_OF_MAIN;
  return named.includes("all") || systems.every((system) => named.includes(system));
}

/**
 * Whether `run` speaks for `systems`: one still going or red does when it was started for them, a green
 * one only with every job of theirs behind it. The run needs its `displayTitle`.
 */
export const speaksFor = (run, jobsOf, systems) =>
  WHOLE_RUN_EVENTS.includes(run?.event) && (run.conclusion === "success" ? runBehind(run.databaseId, jobsOf, systems) !== null : isMeantFor(run.displayTitle, systems));
