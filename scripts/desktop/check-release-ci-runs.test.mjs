import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { RUST_ON_MAC, RUST_WITHOUT_MAC as beta, judgeWorkflowRuns, nextStepFor } from "./check-release-ci-runs.mjs";
import { PORTABLE_JOB, WHOLE_RUN_JOBS } from "./whole-rust-run.mjs";

const sha = "c".repeat(40);

const everyJob = [PORTABLE_JOB, ...WHOLE_RUN_JOBS].map((name) => ({ name, conclusion: "success" }));
/** Run 51483774973 on 79c83e980: green on `schedule`, with only the macOS jobs run. */
const hourlyJobs = everyJob.map((job) => (job.name.endsWith("on macOS") ? job : { ...job, conclusion: "skipped" }));
const jobsOf = () => everyJob;

const run = (databaseId, createdAt, status, conclusion, event = "schedule") => ({
  databaseId,
  createdAt,
  status,
  conclusion,
  event,
  url: `https://github.test/runs/${databaseId}`,
});

test("passes when the newest finished counted run is green", () => {
  const verdict = judgeWorkflowRuns({ runs: [run(1, "2026-11-30T10:00:00Z", "completed", "success")], workflow: beta, jobsOf });
  assert.deepEqual([verdict.ok, verdict.state], [true, "success"]);
});

test("refuses a red run even when an older run on the commit was green", () => {
  const verdict = judgeWorkflowRuns({
    runs: [run(1, "2026-11-30T09:00:00Z", "completed", "success"), run(2, "2026-11-30T10:00:00Z", "completed", "failure")],
    workflow: beta,
    jobsOf,
  });
  assert.deepEqual([verdict.ok, verdict.state, verdict.run.databaseId], [false, "red", 2]);
});

test("a cancelled run hides no older verdict", () => {
  const verdict = judgeWorkflowRuns({
    runs: [run(1, "2026-11-30T09:00:00Z", "completed", "success", "workflow_dispatch"), run(2, "2026-11-30T10:00:00Z", "completed", "cancelled", "workflow_dispatch")],
    workflow: beta,
    jobsOf,
  });
  assert.deepEqual([verdict.ok, verdict.run.databaseId], [true, 1]);
});

test("waits on a run still going and refuses a commit with no run", () => {
  assert.equal(judgeWorkflowRuns({ runs: [run(3, "2026-11-30T10:00:00Z", "in_progress", "", "workflow_dispatch")], workflow: beta, jobsOf }).state, "running");
  assert.equal(judgeWorkflowRuns({ runs: [], workflow: beta, jobsOf }).state, "absent");
});

test("never reads a pull-request run or one of main's hourly runs", () => {
  const pullRequest = [run(4, "2026-11-30T10:00:00Z", "completed", "success", "pull_request")];
  assert.equal(judgeWorkflowRuns({ runs: pullRequest, workflow: beta, jobsOf }).state, "absent");
  const manual = [run(5, "2026-11-30T10:00:00Z", "completed", "success", "workflow_dispatch")];
  assert.equal(judgeWorkflowRuns({ runs: manual, workflow: beta, jobsOf }).state, "success");
  // An hourly run tests only the crates its merges select, so it speaks for no release.
  for (const event of ["schedule", "workflow_dispatch"]) {
    assert.equal(judgeWorkflowRuns({ runs: [run(8, "2026-11-30T10:00:00Z", "completed", "failure", event)], workflow: beta, jobsOf }).state, "red", event);
  }
  assert.equal(judgeWorkflowRuns({ runs: [run(6, "2026-11-30T10:00:00Z", "completed", "success", "repository_dispatch")], workflow: beta, jobsOf }).state, "absent");
});

test("a green scheduled run that left the Windows jobs out speaks for macOS alone", () => {
  const hourly = run(9, "2026-12-24T01:35:00Z", "completed", "success", "schedule");
  const verdict = judgeWorkflowRuns({ runs: [hourly], workflow: beta, jobsOf: () => hourlyJobs });
  assert.deepEqual([verdict.ok, verdict.state], [false, "absent"]);
  assert.equal(judgeWorkflowRuns({ runs: [hourly], workflow: RUST_ON_MAC, jobsOf: () => hourlyJobs }).ok, true);
  const older = run(8, "2026-12-24T00:00:00Z", "completed", "success", "workflow_dispatch");
  assert.equal(judgeWorkflowRuns({ runs: [hourly, older], workflow: beta, jobsOf: (id) => (id === 9 ? hourlyJobs : everyJob) }).run.databaseId, 8);
});

test("a run of main says nothing of macOS, whatever became of it", () => {
  const without = everyJob.map((job) => (job.name.endsWith("on macOS") ? { ...job, conclusion: "skipped" } : job));
  for (const conclusion of ["success", "failure", ""]) {
    const ofMain = run(7, "2026-11-30T10:00:00Z", conclusion ? "completed" : "in_progress", conclusion);
    assert.equal(judgeWorkflowRuns({ runs: [ofMain], workflow: RUST_ON_MAC, jobsOf: () => without }).state, "absent", conclusion || "going");
  }
  const ofMac = { ...run(8, "2026-11-30T11:00:00Z", "completed", "failure", "workflow_dispatch"), displayTitle: "Rust Checks of macos" };
  assert.equal(judgeWorkflowRuns({ runs: [ofMac], workflow: RUST_ON_MAC, jobsOf }).state, "red");
  assert.equal(judgeWorkflowRuns({ runs: [ofMac], workflow: beta, jobsOf }).state, "absent", "a red macOS run says nothing of Windows");
});

test("a red run is rerun in place, and an absent one is offered a manual run", () => {
  const step = (runs) => nextStepFor({ workflow: beta, verdict: judgeWorkflowRuns({ runs, workflow: beta, jobsOf }), repo: "owner/name", ref: "v9.9.9" });
  assert.equal(step([run(7, "2026-11-30T10:00:00Z", "completed", "failure")]), "Rerun its failed jobs with: gh run rerun 7 --failed --repo owner/name");
  assert.match(step([]), /gh workflow run windows-beta-check\.yml/);
  const windows = (conclusion) => ({ ...run(7, "2026-11-30T10:00:00Z", "completed", conclusion, "workflow_dispatch"), displayTitle: "Rust Checks of windows" });
  for (const conclusion of ["failure", "cancelled"]) assert.match(step([windows(conclusion)]), /^Start a run with: .* -f "systems=windows linux"$/, conclusion);
});

test("a run a newer one replaced while it waited is run again by its id, not waited for", () => {
  const replaced = run(7, "2026-12-24T10:00:00Z", "completed", "cancelled");
  const judged = (runs) => judgeWorkflowRuns({ runs, workflow: beta, jobsOf });
  const verdict = judged([replaced]);
  assert.deepEqual([verdict.ok, verdict.state, verdict.run.databaseId], [false, "absent", 7]);
  assert.match(verdict.message, /cancelled before it gave a verdict/);
  assert.equal(nextStepFor({ workflow: beta, verdict, repo: "owner/name", ref: "v9.9.9" }), "Rerun it with: gh run rerun 7 --repo owner/name");
  assert.equal(judged([{ ...replaced, status: "queued", conclusion: "" }]).state, "running", "its rerun is waited for");
  assert.equal(judged([replaced, run(6, "2026-12-24T09:00:00Z", "completed", "success")]).state, "success");
});

/** Runs the command against a stand-in `gh` that answers each workflow file with `runsByFile`, and every run's jobs or each by its id. */
function runCommand(runsByFile, jobs = everyJob) {
  const dir = mkdtempSync(join(tmpdir(), "release-ci-runs-"));
  try {
    const gh = join(dir, "gh");
    writeFileSync(
      gh,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[1] === "view") {
  const jobs = ${JSON.stringify(jobs)};
  process.stdout.write(JSON.stringify({ jobs: Array.isArray(jobs) ? jobs : jobs[args[2]] }));
  process.exit(0);
}
const workflow = args[args.indexOf("--workflow") + 1];
const event = args.includes("--event") ? args[args.indexOf("--event") + 1] : null;
const runs = (${JSON.stringify(runsByFile)}[workflow] ?? []).filter((run) => event === null || run.event === event);
const asked = args[args.indexOf("--json") + 1].split(",");
const answered = runs.slice(0, Number(args[args.indexOf("--limit") + 1])).map((run) => Object.fromEntries(asked.map((field) => [field, run[field]])));
process.stdout.write(JSON.stringify(answered));
`,
    );
    chmodSync(gh, 0o755);
    return spawnSync(
      process.execPath,
      ["scripts/desktop/check-release-ci-runs.mjs", `--sha=${sha}`, "--tag=v9.9.9", "--repo=owner/name"],
      { encoding: "utf8", env: { ...process.env, OATLAS_GH_BIN: gh } },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const green = (event) => [{ databaseId: 1, status: "completed", conclusion: "success", createdAt: "2026-11-30T10:00:00Z", event }];

test("the command refuses a commit with only an hourly run and prints the next step", () => {
  const result = runCommand({ "windows-beta-check.yml": green("repository_dispatch") });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no finished Rust Checks \(Windows and Linux\) run[\s\S]*no finished Rust Checks \(macOS\) run/);
  assert.match(result.stderr, /gh workflow run windows-beta-check\.yml --repo owner\/name --ref v9\.9\.9 -f "systems=windows linux"/);
});

test("the command lays a red run at the system it was started for, by the title it asks GitHub for", () => {
  const titled = (databaseId, systems, conclusion, hour) => ({ ...green("workflow_dispatch")[0], databaseId, conclusion, displayTitle: `Rust Checks of ${systems}`, createdAt: `2026-11-30T${hour}:00:00Z` });
  const jobsOn = ({ displayTitle, conclusion }) => everyJob.map(({ name }) => ({ name, conclusion: / on macOS$/.test(name) === / macos$/.test(displayTitle) ? conclusion : "skipped" }));
  const judged = (...runs) => runCommand({ "windows-beta-check.yml": runs }, Object.fromEntries(runs.map((run) => [run.databaseId, jobsOn(run)])));
  const redMac = judged(titled(1, "macos", "success", "02"), titled(2, "macos", "failure", "03"), titled(3, "windows linux", "success", "05"));
  assert.equal(redMac.status, 1, "a red macOS run was passed over");
  assert.match(redMac.stderr, /Rust Checks \(macOS\) run on this commit concluded failure/);
  const repaired = judged(titled(1, "windows linux", "success", "02"), titled(2, "macos", "failure", "03"), titled(3, "macos", "success", "05"));
  assert.equal(repaired.status, 0, repaired.stderr);
});

test("the command passes on a run of every system, and refuses its red one", () => {
  const whole = (conclusion) => runCommand({ "windows-beta-check.yml": [...green("repository_dispatch"), { ...green("schedule")[0], conclusion }] });
  const passed = whole("success");
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /\(Windows and Linux\) passed on this commit[\s\S]*\(macOS\) passed on this commit/);
  const hourly = runCommand({ "windows-beta-check.yml": green("schedule") }, hourlyJobs);
  assert.equal(hourly.status, 1);
  assert.match(hourly.stderr, /no finished Rust Checks \(Windows and Linux\) run exists/);
  const refused = whole("failure");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Rust Checks \(Windows and Linux\) run on this commit concluded failure/);
});
