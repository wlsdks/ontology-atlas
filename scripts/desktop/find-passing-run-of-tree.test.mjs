import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { passingRunOfTree } from "./find-passing-run-of-tree.mjs";
import { PORTABLE_JOB, WHOLE_RUN_JOBS } from "./whole-rust-run.mjs";

const tree = "a".repeat(40);
const other = "b".repeat(40);
const trees = { head1: tree, head2: other, head3: tree };
const jobs = {
  1: [{ name: "Test Rust on macOS", conclusion: "success" }, { name: "Verify unsigned Windows x64 beta", conclusion: "skipped" }],
  2: [{ name: "Test Rust on macOS", conclusion: "success" }],
  3: [{ name: "Test Rust on macOS", conclusion: "skipped" }],
  4: [{ name: "Test Rust on macOS", conclusion: "success" }, { name: "Test and lint Rust on Windows", conclusion: "failure" }],
};
const find = (runs) =>
  passingRunOfTree({
    runs,
    tree,
    treeOf: (sha) => trees[sha],
    jobsOf: (id) => jobs[id],
    exemptJobs: ["Verify unsigned Windows x64 beta"],
  });

test("reuses a run of the same tree whose every judged job passed", () => {
  assert.equal(find([{ databaseId: 1, headSha: "head1" }]), 1);
});

test("never reuses a run of an event that checks less", () => {
  const runs = [{ databaseId: 1, headSha: "head1", event: "pull_request" }];
  const asked = { runs, tree, treeOf: (sha) => trees[sha], jobsOf: (id) => jobs[id], exemptJobs: ["Verify unsigned Windows x64 beta"] };
  assert.equal(passingRunOfTree(asked), 1);
  assert.equal(passingRunOfTree({ ...asked, excludeEvent: "pull_request" }), null);
});

test("never reuses a run of another tree", () => {
  assert.equal(find([{ databaseId: 2, headSha: "head2" }]), null);
});

test("never reuses a run whose jobs were skipped or one of which failed", () => {
  assert.equal(find([{ databaseId: 3, headSha: "head3" }]), null);
  assert.equal(find([{ databaseId: 4, headSha: "head1" }]), null);
});

test("prints an empty run, so the jobs run, when GitHub cannot be read", () => {
  const dir = mkdtempSync(join(tmpdir(), "passing-run-of-tree-"));
  try {
    const gh = join(dir, "gh");
    writeFileSync(gh, "#!/bin/sh\necho 'rate limited' >&2\nexit 1\n");
    chmodSync(gh, 0o755);
    const result = spawnSync(
      process.execPath,
      ["scripts/desktop/find-passing-run-of-tree.mjs", "--workflow=windows-beta-check.yml", `--tree=${tree}`],
      { encoding: "utf8", env: { ...process.env, OATLAS_GH_BIN: gh, GITHUB_OUTPUT: "" } },
    );
    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), "run=");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reuses a manual run only when it carries the full-set title", () => {
  const withTitle = (runs) =>
    passingRunOfTree({ runs, tree, treeOf: (sha) => trees[sha], jobsOf: (id) => jobs[id], exemptJobs: ["Verify unsigned Windows x64 beta"], dispatchTitle: "Checks: full set" });
  assert.equal(withTitle([{ databaseId: 1, headSha: "head1", event: "workflow_dispatch", displayTitle: "Checks" }]), null);
  assert.equal(withTitle([{ databaseId: 1, headSha: "head1", event: "workflow_dispatch", displayTitle: "Checks: full set" }]), 1);
  assert.equal(withTitle([{ databaseId: 1, headSha: "head1", event: "pull_request", displayTitle: "feat: x" }]), 1);
});

test("a push reuses a run that passed the portable tests, and a whole Rust run only a whole one", () => {
  const plan = { name: "Plan Rust checks", conclusion: "success" };
  const listed = (skipped) => [plan, ...[PORTABLE_JOB, ...WHOLE_RUN_JOBS].map((name) => ({ name, conclusion: skipped.includes(name) ? "skipped" : "success" }))];
  const every = [PORTABLE_JOB, ...WHOLE_RUN_JOBS];
  const reusing = [{ ...plan, steps: [{ name: "Reuse run 9" }] }];
  const search = (event, byId, options) =>
    passingRunOfTree({ runs: [{ databaseId: 8, headSha: "head1", event }], tree, treeOf: (sha) => trees[sha], jobsOf: (id) => byId[id], ...options });
  const push = { requireJob: PORTABLE_JOB };
  const whole = { wholeRust: ["windows", "macos", "linux"] };
  assert.equal(search("pull_request", { 8: listed(WHOLE_RUN_JOBS) }, push), 8);
  assert.equal(search("push", { 8: listed(every) }, push), null, "its portable tests did not run");
  assert.equal(search("push", { 8: [plan] }, push), null, "it lists only its plan");
  assert.equal(search("schedule", { 8: listed([]) }, whole), 8);
  assert.equal(search("schedule", { 8: reusing, 9: listed([]) }, whole), 9, "the run that did the work is named");
  assert.equal(search("schedule", { 8: [plan] }, whole), null, "a green plan alone proves nothing");
  assert.equal(search("schedule", { 8: listed(["Test Rust on Windows (2/4)"]) }, whole), null);
  assert.equal(search("pull_request", { 8: listed([]) }, whole), null);
  const withoutMac = { 8: listed(["Lint Rust on macOS", "Test Rust on macOS"]) };
  assert.deepEqual([search("schedule", withoutMac, whole), search("schedule", withoutMac, { wholeRust: ["windows", "linux"] })], [null, 8]);
});
