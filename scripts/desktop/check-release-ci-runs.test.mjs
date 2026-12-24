import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { RELEASE_CI_WORKFLOWS, judgeWorkflowRuns, nextStepFor } from "./check-release-ci-runs.mjs";

const [checks, beta, linux] = RELEASE_CI_WORKFLOWS;
const sha = "c".repeat(40);

const run = (databaseId, createdAt, status, conclusion, event = "push") => ({
  databaseId,
  createdAt,
  status,
  conclusion,
  event,
  url: `https://github.test/runs/${databaseId}`,
});

test("passes when the newest finished counted run is green", () => {
  const verdict = judgeWorkflowRuns({ runs: [run(1, "2026-11-30T10:00:00Z", "completed", "success")], workflow: checks });
  assert.deepEqual([verdict.ok, verdict.state], [true, "success"]);
});

test("refuses a red run even when an older run on the commit was green", () => {
  const verdict = judgeWorkflowRuns({
    runs: [run(1, "2026-11-30T09:00:00Z", "completed", "success"), run(2, "2026-11-30T10:00:00Z", "completed", "failure", "push")],
    workflow: checks,
  });
  assert.deepEqual([verdict.ok, verdict.state, verdict.run.databaseId], [false, "red", 2]);
});

test("a cancelled run hides no older verdict", () => {
  const verdict = judgeWorkflowRuns({
    runs: [run(1, "2026-11-30T09:00:00Z", "completed", "success", "workflow_dispatch"), run(2, "2026-11-30T10:00:00Z", "completed", "cancelled", "workflow_dispatch")],
    workflow: beta,
  });
  assert.deepEqual([verdict.ok, verdict.run.databaseId], [true, 1]);
});

test("waits on a run still going and refuses a commit with no run", () => {
  assert.equal(judgeWorkflowRuns({ runs: [run(3, "2026-11-30T10:00:00Z", "in_progress", "", "workflow_dispatch")], workflow: beta }).state, "running");
  assert.equal(judgeWorkflowRuns({ runs: [], workflow: beta }).state, "absent");
});

test("never reads a pull-request run, and Checks never reads a manual run that may plan a subset", () => {
  const pullRequest = [run(4, "2026-11-30T10:00:00Z", "completed", "success", "pull_request")];
  assert.equal(judgeWorkflowRuns({ runs: pullRequest, workflow: beta }).state, "absent");
  const manual = [run(5, "2026-11-30T10:00:00Z", "completed", "success", "workflow_dispatch")];
  assert.equal(judgeWorkflowRuns({ runs: manual, workflow: checks }).state, "absent");
  assert.equal(judgeWorkflowRuns({ runs: manual, workflow: beta }).state, "success");
  // A push tests only the crates its change selects, so it speaks for no release.
  assert.equal(judgeWorkflowRuns({ runs: [run(6, "2026-11-30T10:00:00Z", "completed", "success")], workflow: beta }).state, "absent");
});

test("the Linux lane speaks through a push or a manual run, never a pull-request run", () => {
  assert.equal(linux.file, "linux-check.yml");
  for (const event of ["push", "workflow_dispatch"]) {
    assert.equal(judgeWorkflowRuns({ runs: [run(8, "2026-11-30T10:00:00Z", "completed", "success", event)], workflow: linux }).state, "success");
  }
  assert.equal(judgeWorkflowRuns({ runs: [run(9, "2026-11-30T10:00:00Z", "completed", "success", "pull_request")], workflow: linux }).state, "absent");
  const red = judgeWorkflowRuns({
    runs: [run(10, "2026-11-30T09:00:00Z", "completed", "success", "push"), run(11, "2026-11-30T10:00:00Z", "completed", "failure", "workflow_dispatch")],
    workflow: linux,
  });
  assert.deepEqual([red.ok, red.state, red.run.databaseId], [false, "red", 11]);
});

test("a red run is rerun in place, and only a workflow whose manual runs count is offered one", () => {
  const red = judgeWorkflowRuns({ runs: [run(7, "2026-11-30T10:00:00Z", "completed", "failure")], workflow: checks });
  assert.equal(
    nextStepFor({ workflow: checks, verdict: red, repo: "owner/name", ref: "v9.9.9" }),
    "Rerun its failed jobs with: gh run rerun 7 --failed --repo owner/name",
  );
  const absent = judgeWorkflowRuns({ runs: [], workflow: checks });
  assert.doesNotMatch(nextStepFor({ workflow: checks, verdict: absent, repo: "owner/name", ref: "v9.9.9" }), /gh workflow run/);
  const absentBeta = judgeWorkflowRuns({ runs: [], workflow: beta });
  assert.match(nextStepFor({ workflow: beta, verdict: absentBeta, repo: "owner/name", ref: "v9.9.9" }), /gh workflow run windows-beta-check\.yml/);
});

/** Runs the command against a stand-in `gh` that answers each workflow file with `runsByFile`. */
function runCommand(runsByFile) {
  const dir = mkdtempSync(join(tmpdir(), "release-ci-runs-"));
  try {
    const gh = join(dir, "gh");
    writeFileSync(
      gh,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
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

test("the command refuses with the next step for each workflow that is not green", () => {
  const result = runCommand({ "checks.yml": green("push") });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Checks passed on this commit/);
  assert.match(result.stderr, /no finished Windows x64 Beta Check run/);
  assert.match(result.stderr, /gh workflow run windows-beta-check\.yml --repo owner\/name --ref v9\.9\.9/);
  assert.match(result.stderr, /no finished Linux App Check run/);
  assert.match(result.stderr, /gh workflow run linux-check\.yml --repo owner\/name --ref v9\.9\.9/);
  assert.doesNotMatch(result.stderr, /gh workflow run checks\.yml/);
});

test("the command refuses a tag whose only missing verdict is the Linux lane, and passes once it is green", () => {
  const withoutLinux = { "checks.yml": green("push"), "windows-beta-check.yml": green("workflow_dispatch") };
  const refused = runCommand(withoutLinux);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /no finished Linux App Check run/);
  assert.doesNotMatch(refused.stderr, /Windows x64 Beta Check/);
  const passed = runCommand({ ...withoutLinux, "linux-check.yml": green("push") });
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /Linux App Check passed on this commit/);
});

test("hourly runs neither count for a release nor push its red manual run off the page", () => {
  const hourly = Array.from({ length: 40 }, (_, index) => ({ ...green("schedule")[0], databaseId: 100 + index, createdAt: "2026-12-01T10:00:00Z" }));
  const others = { "checks.yml": green("push"), "linux-check.yml": green("push") };
  const refused = runCommand({ ...others, "windows-beta-check.yml": hourly });
  assert.match(refused.stderr, /no finished Windows x64 Beta Check run/);
  const red = runCommand({ ...others, "windows-beta-check.yml": [...hourly, { ...green("workflow_dispatch")[0], conclusion: "failure" }] });
  assert.equal(red.status, 1);
  assert.match(red.stderr, /Windows x64 Beta Check run on this commit concluded failure/);
});
