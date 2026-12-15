import assert from "node:assert/strict";
import test from "node:test";

import { newestCountedRuns, parseGateArgs, readUntilSettled, rerunOrWaitStep } from "./release-run-gate.mjs";

const sha = "a".repeat(40);
const refuse = (message) => {
  throw new Error(message);
};

test("the arguments take a full SHA, an owner/name repo and a v-prefixed tag, and refuse anything else", () => {
  assert.deepEqual(parseGateArgs(["--", `--sha=${sha.toUpperCase()}`, "--tag=v1.2.3", "--wait-minutes=5"], refuse), {
    repo: "wlsdks/ontology-atlas",
    sha,
    tag: "v1.2.3",
    waitMinutes: 5,
  });
  assert.throws(() => parseGateArgs([`--sha=${sha}`, "--force"], refuse), /unknown argument: --force/);
  assert.throws(() => parseGateArgs(["--sha=abc123"], refuse), /full 40-character commit SHA, got abc123/);
  assert.throws(() => parseGateArgs([`--sha=${sha}`, "--repo=name"], refuse), /owner\/name/);
  assert.throws(() => parseGateArgs([`--sha=${sha}`, "--tag=1.2.3"], refuse), /v-prefixed tag/);
  assert.throws(() => parseGateArgs([`--sha=${sha}`, "--wait-minutes=-1"], refuse), /number of minutes/);
});

test("a cancelled run hides no older verdict, and only counted runs are read", () => {
  const runs = [
    { databaseId: 1, status: "completed", conclusion: "failure", createdAt: "2026-12-01T10:00:00Z", event: "push" },
    { databaseId: 2, status: "completed", conclusion: "cancelled", createdAt: "2026-12-01T11:00:00Z", event: "push" },
    { databaseId: 3, status: "in_progress", conclusion: "", createdAt: "2026-12-01T12:00:00Z", event: "push" },
    { databaseId: 4, status: "completed", conclusion: "success", createdAt: "2026-12-01T13:00:00Z", event: "schedule" },
  ];
  const { finished, running } = newestCountedRuns(runs, (run) => run.event === "push");
  assert.equal(finished.databaseId, 1);
  assert.equal(running.databaseId, 3);
  assert.deepEqual(newestCountedRuns(null, () => true), { finished: undefined, running: undefined });
});

test("a red run is rerun in place, a running one is waited for, and the rest are left to the gate", () => {
  const repo = "owner/name";
  assert.match(rerunOrWaitStep({ verdict: { state: "red", run: { databaseId: 7 } }, repo }), /gh run rerun 7 --failed --repo owner\/name/);
  assert.equal(rerunOrWaitStep({ verdict: { state: "running", run: { url: "https://run" } }, repo }), "Wait for https://run to finish.");
  assert.equal(rerunOrWaitStep({ verdict: { state: "absent", run: null }, repo }), null);
});

test("with no minutes to wait, the first reading is the answer even while a run is going", async () => {
  let reads = 0;
  const entries = await readUntilSettled({
    read: () => {
      reads += 1;
      return [{ verdict: { state: "running", message: "still going" } }];
    },
    waitMinutes: 0,
    prefix: "release-run-gate-test",
  });
  assert.equal(reads, 1);
  assert.equal(entries[0].verdict.state, "running");
});
