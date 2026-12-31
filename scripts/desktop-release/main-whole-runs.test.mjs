import assert from "node:assert/strict";
import test from "node:test";

import { PORTABLE_JOB, WHOLE_RUN_JOBS } from "../desktop/whole-rust-run.mjs";
import { WHOLE_RUN_TITLE } from "../lib/landing/pr-land/main-health.mjs";
import { redWholeRuns } from "./main-whole-runs.mjs";

const [red, green] = ["a", "b"].map((letter) => letter.repeat(40));
const run = (databaseId, conclusion, headSha) => ({ databaseId, conclusion, headSha, headBranch: "main", event: "schedule", displayTitle: WHOLE_RUN_TITLE, attempt: 1, createdAt: `2026-12-24T0${databaseId}:00:00Z`, updatedAt: `2026-12-24T0${databaseId}:20:00Z`, url: `https://x/${databaseId}` });
const everyJob = [PORTABLE_JOB, ...WHOLE_RUN_JOBS].map((name, id) => ({ id, name, status: "completed", conclusion: "success" }));

/** What a release is told over these newest runs of the browser suite and of Rust; `null` reads as unreadable. */
function asked({ browser = [run(1, "success", green)], rust = [run(1, "success", green)], holds = () => true } = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    const rows = args.includes("e2e.yml") ? browser : rust;
    if (args[0] === "run") return rows ? { ok: true, output: JSON.stringify(rows) } : { ok: false, output: "HTTP 502" };
    if (/filter=latest/.test(args[1])) return { ok: true, output: JSON.stringify([{ id: 1, name: "Lint Rust on Windows", status: "completed", conclusion: "failure", runner_name: "r", steps: 9 }]) };
    if (/\/jobs\?per_page=100$/.test(args[1]) && !args.includes("--jq")) return { ok: true, output: JSON.stringify({ jobs: everyJob }) };
    return { ok: true, output: "" };
  };
  return { ...redWholeRuns({ repo: "o/r", gh, holds, nowMs: Date.parse("2026-12-24T06:00:00Z") }), calls };
}

test("a release over green whole runs of main goes on", () => {
  const { red: found, unread, calls } = asked();
  assert.deepEqual([found, unread], [[], []]);
  const lists = calls.filter(([command]) => command === "run");
  assert.ok(lists.length >= 2);
  for (const list of lists) assert.deepEqual(list.slice(-2), ["--repo", "o/r"]);
});

test("a red whole run whose commit the release holds stops it, with what to run once it is repaired", () => {
  const rust = asked({ rust: [run(3, "failure", red), run(1, "success", green)] }).red;
  assert.equal(rust.length, 1);
  assert.match(rust[0], /^the whole Rust run on main failed[^]*in Lint Rust on Windows[^]*gh workflow run windows-beta-check\.yml --repo o\/r --ref main$/);
  const both = asked({ rust: [run(3, "failure", red)], browser: [run(3, "failure", red)] }).red;
  assert.equal(both.length, 2);
  assert.match(both[0], /^the whole browser run on main failed[^]*gh workflow run e2e\.yml/);
});

test("a red run of a commit the release does not hold, and one a later green lifted, stop nothing", () => {
  const rows = [run(3, "failure", red)];
  assert.deepEqual(asked({ rust: rows, browser: rows, holds: (sha) => sha !== red }).red, []);
  const lifted = [run(4, "success", green), ...rows];
  assert.deepEqual(asked({ rust: lifted, browser: lifted }).red, []);
});

test("runs that cannot be read are named and stop nothing, since the release's own gates still ask", () => {
  const { red: found, unread } = asked({ rust: null, browser: null });
  assert.deepEqual([found, unread], [[], ["whole browser run", "whole Rust run"]]);
});
