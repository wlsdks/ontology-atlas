import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { earlierRuns, listWorkflowRuns, newestCountedRuns, parseGateArgs, readUntilSettled, rerunOrWaitStep, sameTreeRuns } from "./release-run-gate.mjs";

const sha = "a".repeat(40);
const refuse = (message) => {
  throw new Error(message);
};

test("the arguments take a full SHA, an owner/name repo and a v-prefixed tag, and refuse anything else", () => {
  assert.deepEqual(parseGateArgs(["--", `--sha=${sha.toUpperCase()}`, "--tag=v1.2.3", "--wait-minutes=5"], refuse), {
    repo: "wlsdks/ontology-atlas",
    sha,
    tree: "",
    tag: "v1.2.3",
    waitMinutes: 5,
  });
  assert.throws(() => parseGateArgs([`--sha=${sha}`, "--force"], refuse), /unknown argument: --force/);
  assert.throws(() => parseGateArgs(["--sha=abc123"], refuse), /full 40-character commit SHA, got abc123/);
  assert.throws(() => parseGateArgs([`--sha=${sha}`, "--repo=name"], refuse), /owner\/name/);
  assert.throws(() => parseGateArgs([`--sha=${sha}`, "--tree=abc123"], refuse), /full 40-character Git tree id, got abc123/);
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

const repo = "wlsdks/ontology-atlas";
const tree = "c".repeat(40);
/** A run of GitHub's workflow-runs API: a person's full-set dispatch on the version branch. */
const branchRun = (over = {}) => ({
  id: 9,
  event: "workflow_dispatch",
  status: "completed",
  conclusion: "success",
  created_at: "2026-12-19T10:00:00Z",
  html_url: "https://run/9",
  display_title: "Checks: full set",
  head_sha: "b".repeat(40),
  head_commit: { tree_id: tree },
  head_repository: { full_name: repo },
  ...over,
});

test("only this repository's manual runs on the exact tree count beside the commit's own", () => {
  const counted = (over) => sameTreeRuns({ runs: [branchRun(over)], repo, sha, tree }).map((run) => run.databaseId);
  assert.deepEqual(counted(), [9]);
  for (const over of [
    { head_commit: { tree_id: "d".repeat(40) } },
    { event: "pull_request" },
    { event: "push" },
    { head_repository: { full_name: "someone/ontology-atlas" } },
    { head_repository: null },
    { head_sha: sha },
  ]) {
    assert.deepEqual(counted(over), [], JSON.stringify(over));
  }
});

/** Runs a gate's command against a `gh` that knows no run on the commit and these runs of the workflow. */
function gate(script, runs, args = [`--tree=${tree}`]) {
  const dir = mkdtempSync(join(tmpdir(), "release-run-gate-"));
  const gh = join(dir, "gh");
  writeFileSync(gh, `#!/usr/bin/env node
const line = process.argv.slice(2).join(" ");
process.stdout.write(line.startsWith("run list") ? "[]" : ${JSON.stringify(JSON.stringify({ workflow_runs: runs }))});
`);
  chmodSync(gh, 0o755);
  const result = spawnSync(process.execPath, [script, `--sha=${sha}`, ...args], { encoding: "utf8", env: { ...process.env, OATLAS_GH_BIN: gh } });
  rmSync(dir, { recursive: true, force: true });
  return result;
}

for (const [script, title] of [
  ["scripts/desktop-release/check-release-full-checks.mjs", "Checks: full set"],
  ["scripts/desktop-release/check-release-browser-gate.mjs", "Browser suite: whole run"],
]) {
  test(`${script} passes on a whole green run of the same tree and on nothing less`, () => {
    const whole = { display_title: title };
    assert.equal(gate(script, [branchRun(whole)]).status, 0);
    assert.equal(gate(script, [branchRun(whole)], []).status, 1, "without --tree only the commit's runs count");
    assert.equal(gate(script, [branchRun({ ...whole, head_commit: { tree_id: "d".repeat(40) } })]).status, 1);
    assert.equal(gate(script, [branchRun({ ...whole, display_title: "feat: something" })]).status, 1, "a partial run");
    const newerRed = branchRun({ ...whole, id: 10, conclusion: "failure", created_at: "2026-12-19T11:00:00Z" });
    const red = gate(script, [branchRun(whole), newerRed]);
    assert.equal(red.status, 1);
    assert.match(red.stderr, /concluded failure/);
  });
}

test("an older commit's manual run counts only while its verdict still stands, and never one of a fork or a pull request", () => {
  const repo = "owner/name";
  const run = (id, over = {}) => ({
    id, event: "workflow_dispatch", status: "completed", conclusion: "success", head_sha: String(id).repeat(40),
    head_commit: { tree_id: "d".repeat(40) }, head_repository: { full_name: repo }, html_url: `https://run/${id}`, ...over,
  });
  const runs = [run(1), run(2), run(3, { event: "pull_request" }), run(4, { head_repository: { full_name: "someone/name" } }), run(5, { head_commit: { tree_id: "c".repeat(40) } }), ...Array.from({ length: 20 }, () => run(2)), run(1, { conclusion: "failure" }), run(1, { status: "in_progress", conclusion: null })];
  const asked = [];
  const taken = earlierRuns({ runs, repo, sha, tree: "c".repeat(40), stillStands: (from) => asked.push(from) && from.startsWith("1") });
  // Many runs of other branches hide none, and a red one of older files may be what was repaired since.
  assert.deepEqual(taken.map(({ databaseId, status, conclusion }) => [databaseId, status, conclusion]), [[1, "completed", "success"], [1, "in_progress", ""]]);
  assert.match(taken[0].url, /^https:\/\/run\/1 on 1{12}, which the release differs from only in files this check does not read$/);
});

test("a question GitHub did not answer is no word on an older run, and the next look asks it again", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-run-gate-"));
  const gh = join(dir, "gh");
  const older = "e".repeat(40);
  const answer = (says) => {
    writeFileSync(gh, `#!/usr/bin/env node
const line = process.argv.slice(2).join(" ");
if (line.includes("/compare/") && ${JSON.stringify(says)}) { console.error(${JSON.stringify(says)}); process.exit(1); }
process.stdout.write(line.startsWith("run list") ? "[]" : line.includes("/compare/") ? ${JSON.stringify(JSON.stringify({ status: "identical" }))} : ${JSON.stringify(JSON.stringify({ workflow_runs: [branchRun({ head_sha: older, head_commit: { tree_id: "d".repeat(40) } })] }))});
`);
    chmodSync(gh, 0o755);
  };
  const before = process.env.OATLAS_GH_BIN;
  process.env.OATLAS_GH_BIN = gh;
  const list = (commit) => listWorkflowRuns({ repo, workflow: "e2e.yml", sha: commit, tree, isHarmless: () => true, fail: (message) => { throw new Error(message); } }).length;
  try {
    for (const lost of ["connect: network is unreachable", "gh: Server Error (HTTP 502)", "gh: Bad credentials (HTTP 401)"]) {
      answer(lost);
      assert.throws(() => list(sha), new RegExp(lost.slice(0, 12)));
    }
    answer("gh: Not Found (HTTP 404)");
    assert.equal(list("f".repeat(40)), 0, "a commit GitHub does not know stands for nothing");
    answer("");
    assert.equal(list(sha), 1);
  } finally {
    if (before === undefined) delete process.env.OATLAS_GH_BIN;
    else process.env.OATLAS_GH_BIN = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
