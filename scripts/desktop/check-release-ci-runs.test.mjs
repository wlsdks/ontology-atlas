import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { RELEASE_CI_WORKFLOWS, judgeWorkflowRuns, nextStepFor } from "./check-release-ci-runs.mjs";

const [checks, beta] = RELEASE_CI_WORKFLOWS;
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

test("the command refuses with the next step for each workflow that is not green", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-ci-runs-"));
  try {
    const gh = join(dir, "gh");
    writeFileSync(
      gh,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
const workflow = args[args.indexOf("--workflow") + 1];
const runs = workflow === "checks.yml"
  ? [{ databaseId: 1, status: "completed", conclusion: "success", createdAt: "2026-11-30T10:00:00Z", event: "push" }]
  : [];
process.stdout.write(JSON.stringify(runs));
`,
    );
    chmodSync(gh, 0o755);
    const result = spawnSync(
      process.execPath,
      ["scripts/desktop/check-release-ci-runs.mjs", `--sha=${sha}`, "--tag=v9.9.9", "--repo=owner/name"],
      { encoding: "utf8", env: { ...process.env, OATLAS_GH_BIN: gh } },
    );
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Checks passed on this commit/);
    assert.match(result.stderr, /no finished Windows x64 Beta Check run/);
    assert.match(result.stderr, /gh workflow run windows-beta-check\.yml --repo owner\/name --ref v9\.9\.9/);
    assert.doesNotMatch(result.stderr, /gh workflow run checks\.yml/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
