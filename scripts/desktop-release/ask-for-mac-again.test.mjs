import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { LAST_ASK, askForMacAgain, isLeftWithoutMac } from "./ask-for-mac-again.mjs";

const NOW = Date.parse("2026-12-30T10:00:00Z");
const ago = (seconds) => new Date(NOW - seconds * 1000).toISOString();
const run = (over = {}) => ({ id: 5, status: "queued", conclusion: null, run_attempt: 1, ...over });
const mac = (over = {}) => ({ name: "mac", status: "queued", labels: ["macos-15"], runner_name: "", created_at: ago(90), ...over });
const done = { name: "first", status: "completed", conclusion: "success", labels: ["ubuntu-latest"], runner_name: "GitHub Actions 1", created_at: ago(300) };

test("a macOS job is asked for again only after its minute without a runner", () => {
  assert.equal(isLeftWithoutMac(run(), [done, mac()], NOW), true);
  assert.equal(isLeftWithoutMac(run(), [done, mac({ created_at: ago(59) })], NOW), false);
  assert.equal(isLeftWithoutMac(run(), [done, mac({ runner_name: "GitHub Actions 2" })], NOW), false);
  assert.equal(isLeftWithoutMac(run(), [mac({ labels: ["windows-2022"] })], NOW), false);
  assert.equal(isLeftWithoutMac(run({ status: "completed" }), [mac()], NOW), false);
});

test("a run in which another job works is never cancelled, and neither is one near GitHub's limit of reruns", () => {
  for (const runner_name of ["GitHub Actions 1", null]) {
    assert.equal(isLeftWithoutMac(run({ status: "in_progress" }), [{ ...done, status: "in_progress", runner_name }, mac()], NOW), false);
  }
  assert.equal(isLeftWithoutMac(run({ run_attempt: LAST_ASK - 1 }), [mac()], NOW), true);
  assert.equal(isLeftWithoutMac(run({ run_attempt: LAST_ASK }), [mac()], NOW), false);
});

/** Asks with a `gh` that goes through `runs`, one per question, the last for good. */
function ask({ runs, jobs = [mac({ created_at: "2026-12-01T00:00:00Z" })], refuses = "", refusals = Infinity }) {
  const dir = mkdtempSync(path.join(tmpdir(), "ask-for-mac-"));
  const calls = path.join(dir, "calls");
  const gh = path.join(dir, "gh");
  writeFileSync(gh, `#!/usr/bin/env node
const fs = require("node:fs");
const line = process.argv.slice(2).join(" ");
fs.appendFileSync(${JSON.stringify(calls)}, line + "\\n");
const asked = (part) => fs.readFileSync(${JSON.stringify(calls)}, "utf8").split("\\n").filter((each) => each.endsWith(part) || each.startsWith(part)).length;
const refuses = ${JSON.stringify(refuses)};
if (refuses && line.startsWith(refuses) && asked(refuses) <= ${refusals === Infinity ? 99 : refusals}) { process.stderr.write("refused"); process.exit(1); }
if (line.includes("/jobs?")) process.stdout.write(${JSON.stringify(JSON.stringify({ jobs }))});
else if (line.endsWith("actions/runs/5")) { const runs = ${JSON.stringify(runs)}; process.stdout.write(JSON.stringify(runs[Math.min(asked("actions/runs/5"), runs.length) - 1])); }
`);
  chmodSync(gh, 0o755);
  const before = process.env.OATLAS_GH_BIN;
  process.env.OATLAS_GH_BIN = gh;
  const said = [];
  const waits = [];
  try {
    let asked;
    let error = null;
    try {
      asked = askForMacAgain({ repo: "o/r", runId: 5, log: (line) => said.push(line), wait: (ms) => waits.push(ms) });
    } catch (thrown) {
      error = thrown.message;
    }
    const acts = (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : []).filter((line) => line.startsWith("run "));
    return { asked, error, acts, said, waits };
  } finally {
    if (before === undefined) delete process.env.OATLAS_GH_BIN;
    else process.env.OATLAS_GH_BIN = before;
    rmSync(dir, { recursive: true, force: true });
  }
}

const CANCEL = "run cancel 5 --repo o/r";
const RERUN = "run rerun 5 --failed --repo o/r";
const cancelled = run({ status: "completed", conclusion: "cancelled" });

test("the run is cancelled, waited for, and only its unfinished jobs start again", () => {
  const { asked, acts, said, waits } = ask({ runs: [run(), run(), cancelled, cancelled, run({ run_attempt: 2 })] });
  assert.equal(asked, true);
  assert.deepEqual(acts, [CANCEL, RERUN]);
  assert.equal(waits.length, 2, "it waits for the end, and again until the run is under way");
  assert.match(said.join(), /attempt 2/);
});

test("a runner that came at the last moment is kept, and a refused cancel changes nothing", () => {
  assert.deepEqual(ask({ runs: [run(), run({ status: "completed", conclusion: "success" })] }).acts, [CANCEL]);
  const refused = ask({ runs: [run()], refuses: "run cancel" });
  assert.deepEqual([refused.asked, refused.acts], [false, [CANCEL]]);
});

test("a cancelled run is never left silently: the start is tried again, then named for a person", () => {
  const second = ask({ runs: [run(), cancelled, run({ run_attempt: 2 })], refuses: "run rerun", refusals: 1 });
  assert.deepEqual([second.asked, second.acts], [true, [CANCEL, RERUN, RERUN]]);
  const never = ask({ runs: [run(), cancelled], refuses: "run rerun" });
  assert.match(never.error, /did not start it again: refused[\s\S]*gh run rerun 5 --failed --repo o\/r/);
  assert.match(ask({ runs: [run()] }).error, /does not end it[\s\S]*gh run rerun 5 --failed/);
});
