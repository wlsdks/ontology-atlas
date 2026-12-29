import assert from "node:assert/strict";
import test from "node:test";

import { JOBS_OF_SYSTEM, NAMED_RUN_TITLE, PORTABLE_JOB, SYSTEMS_OF_MAIN, WHOLE_RUN_JOBS, runBehind, speaksFor } from "./whole-rust-run.mjs";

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

const EVERY = Object.keys(JOBS_OF_SYSTEM);

test("a run speaks for the systems whose jobs all passed, in it or in the run it names", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((id) => runBehind(id, jobsOf, EVERY)), [1, 1, null, null, null]);
  assert.deepEqual([1, 2, 3, 4, 5].map((id) => runBehind(id, jobsOf, ["macos"])), [1, 1, 3, 3, null]);
  for (const name of every) assert.equal(runBehind(1, () => jobs([name]), EVERY), null, name);
  const ofMain = () => jobs(JOBS_OF_SYSTEM.macos);
  assert.deepEqual([SYSTEMS_OF_MAIN, ["macos"]].map((systems) => runBehind(1, ofMain, systems)), [1, null]);
});

test("a red or running run speaks for what it was started for, a green one for what it did, and a push for nothing", () => {
  const unread = () => assert.fail("read the jobs");
  const byHand = (conclusion, named) => ({ databaseId: 1, event: "workflow_dispatch", conclusion, displayTitle: named ? `${NAMED_RUN_TITLE}${named}` : "Rust Checks" });
  for (const conclusion of ["", "failure", "cancelled"]) {
    const speaks = (named, systems) => speaksFor(byHand(conclusion, named), unread, systems);
    assert.deepEqual([speaks(null, SYSTEMS_OF_MAIN), speaks(null, ["macos"])], [true, false], "a run of main leaves macOS out");
    assert.deepEqual([speaks("windows linux", SYSTEMS_OF_MAIN), speaks("windows linux", ["macos"])], [true, false]);
    assert.deepEqual([speaks("macos", ["macos"]), speaks("macos", SYSTEMS_OF_MAIN), speaks("windows", SYSTEMS_OF_MAIN)], [true, false, false]);
    assert.deepEqual([speaks("all", ["macos"]), speaks("all", SYSTEMS_OF_MAIN)], [true, true]);
  }
  assert.deepEqual([1, 3].map((databaseId) => speaksFor({ databaseId, event: "schedule", conclusion: "success" }, jobsOf, SYSTEMS_OF_MAIN)), [true, false]);
  assert.equal(speaksFor({ databaseId: 1, event: "push", conclusion: "success" }, unread, ["macos"]), false);
});
