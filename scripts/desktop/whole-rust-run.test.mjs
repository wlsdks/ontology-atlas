import assert from "node:assert/strict";
import test from "node:test";

import { PARTIAL_RUN_TITLE, PORTABLE_JOB, SYSTEMS_OF_MAIN, WHOLE_RUN_JOBS, countsAsWhole, wholeRunBehind } from "./whole-rust-run.mjs";

const jobs = (skipped = [], steps = []) =>
  [{ name: "Plan Rust checks", conclusion: "success", steps }, ...[PORTABLE_JOB, ...WHOLE_RUN_JOBS].map((name) => ({ name, conclusion: skipped.includes(name) ? "skipped" : "success", steps: [] }))];
const every = [PORTABLE_JOB, ...WHOLE_RUN_JOBS];
const RUNS = {
  1: jobs(),
  2: jobs(every, [{ name: "Reuse run 1" }]),
  // Run 51483774973: the hourly macOS run of 2026-12-24, green with Windows, goldens and Linux left out.
  3: jobs(every.filter((name) => !name.endsWith("on macOS"))),
  4: jobs(every, [{ name: "Reuse run 3" }]),
  5: [{ name: "Plan Rust checks", conclusion: "success" }],
};
const jobsOf = (id) => RUNS[id];

test("a whole run passed every job, itself or through the run it names", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((id) => wholeRunBehind(id, jobsOf)), [1, 1, null, null, null]);
  for (const name of every) assert.equal(wholeRunBehind(1, () => jobs([name])), null, name);
  // A run of main leaves macOS out: enough for main, never for a release.
  const ofMain = () => jobs(every.filter((name) => name.endsWith("on macOS")));
  assert.deepEqual([wholeRunBehind(1, ofMain, SYSTEMS_OF_MAIN), wholeRunBehind(1, ofMain)], [1, null]);
});

test("a red or running run counts without its jobs, a green one only with them, and a push never", () => {
  const unread = () => assert.fail("read the jobs");
  assert.equal(countsAsWhole({ databaseId: 1, event: "schedule", conclusion: "failure" }, unread), true);
  assert.equal(countsAsWhole({ databaseId: 1, event: "workflow_dispatch", conclusion: "" }, unread), true);
  assert.equal(countsAsWhole({ databaseId: 1, event: "push", conclusion: "success" }, unread), false);
  assert.deepEqual([1, 3].map((databaseId) => countsAsWhole({ databaseId, event: "schedule", conclusion: "success" }, jobsOf)), [true, false]);
  for (const conclusion of ["", "failure", "cancelled", "success"]) {
    const one = { databaseId: 1, event: "workflow_dispatch", conclusion, displayTitle: `${PARTIAL_RUN_TITLE}windows` };
    assert.equal(countsAsWhole(one, unread), false, `a run of one system, ${conclusion || "running"}`);
  }
});
