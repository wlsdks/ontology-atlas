import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { RELEASE_CI_WORKFLOWS, judgeWorkflowRuns, nextStepFor } from "./check-release-ci-runs.mjs";
import { PORTABLE_JOB, WHOLE_RUN_JOBS } from "./whole-rust-run.mjs";

const [beta] = RELEASE_CI_WORKFLOWS;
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

test("a green scheduled run that left jobs out, as the hourly macOS runs did, is no whole run", () => {
  const hourly = run(9, "2026-12-24T01:35:00Z", "completed", "success", "schedule");
  const verdict = judgeWorkflowRuns({ runs: [hourly], workflow: beta, jobsOf: () => hourlyJobs });
  assert.deepEqual([verdict.ok, verdict.state], [false, "absent"]);
  const older = run(8, "2026-12-24T00:00:00Z", "completed", "success", "workflow_dispatch");
  assert.equal(judgeWorkflowRuns({ runs: [hourly, older], workflow: beta, jobsOf: (id) => (id === 9 ? hourlyJobs : everyJob) }).run.databaseId, 8);
});

test("a red run is rerun in place, and an absent one is offered a manual run", () => {
  const step = (runs) => nextStepFor({ workflow: beta, verdict: judgeWorkflowRuns({ runs, workflow: beta, jobsOf }), repo: "owner/name", ref: "v9.9.9" });
  assert.equal(step([run(7, "2026-11-30T10:00:00Z", "completed", "failure")]), "Rerun its failed jobs with: gh run rerun 7 --failed --repo owner/name");
  assert.match(step([]), /gh workflow run windows-beta-check\.yml/);
  const windows = (conclusion) => ({ ...run(7, "2026-11-30T10:00:00Z", "completed", conclusion, "workflow_dispatch"), displayTitle: "Rust Checks of windows" });
  for (const conclusion of ["failure", "cancelled"]) assert.match(step([windows(conclusion)]), /^Start a run with: .* -f systems=all$/, conclusion);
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

/** Runs the command against a stand-in `gh` that answers each workflow file with `runsByFile`. */
function runCommand(runsByFile, jobs = everyJob) {
  const dir = mkdtempSync(join(tmpdir(), "release-ci-runs-"));
  try {
    const gh = join(dir, "gh");
    writeFileSync(
      gh,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[1] === "view") {
  process.stdout.write(${JSON.stringify(JSON.stringify({ jobs }))});
  process.exit(0);
}
const workflow = args[args.indexOf("--workflow") + 1];
const event = args.includes("--event") ? args[args.indexOf("--event") + 1] : null;
const runs = (${JSON.stringify(runsByFile)}[workflow] ?? []).filter((run) => event === null || run.event === event);
process.stdout.write(JSON.stringify(runs.slice(0, Number(args[args.indexOf("--limit") + 1]))));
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
  assert.match(result.stderr, /no finished whole Rust Checks run/);
  assert.match(result.stderr, /gh workflow run windows-beta-check\.yml --repo owner\/name --ref v9\.9\.9 -f systems=all/);
});

test("the command passes on a scheduled whole run of the commit, and refuses its red one", () => {
  const whole = (conclusion) => runCommand({ "windows-beta-check.yml": [...green("repository_dispatch"), { ...green("schedule")[0], conclusion }] });
  const passed = whole("success");
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /whole Rust Checks passed on this commit/);
  const hourly = runCommand({ "windows-beta-check.yml": green("schedule") }, hourlyJobs);
  assert.equal(hourly.status, 1);
  assert.match(hourly.stderr, /no finished whole Rust Checks run exists/);
  const refused = whole("failure");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /whole Rust Checks run on this commit concluded failure/);
});
