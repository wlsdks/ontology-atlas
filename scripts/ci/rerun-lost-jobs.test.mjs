import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { ADVISORY_JOBS, LAST_ATTEMPT, STEPS_ABOUT_OTHERS, isBetweenAttempts, isOutdated, lostJobs } from "./rerun-lost-jobs.mjs";

const shard = (conclusion) => ({ name: `Browser suite (${conclusion})`, conclusion });

test("a failed first attempt with a job GitHub cancelled reruns that job", () => {
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 1 }, [shard("success"), shard("cancelled")]), ["Browser suite (cancelled)"]);
});

test("a run that failed only on a red job is not rerun", () => {
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 1 }, [shard("success"), shard("failure")]), []);
});

test("a job that ran and failed keeps a lost one beside it from running again, and one that failed for the lost one does not", () => {
  const at = (...jobs) => lostJobs({ conclusion: "failure", runAttempt: 1 }, jobs);
  const failedAt = (name) => ({ name: "Browser suite (1/4)", conclusion: "failure", steps: [{ name: "Set up job", conclusion: "success" }, { name, conclusion: "failure" }, { name: "Run browser evidence", conclusion: "skipped" }] });
  const lost = { name: "Build browser artifact", conclusion: "cancelled" };
  assert.deepEqual(at(lost, failedAt("Run browser evidence")), []);
  assert.deepEqual(at(lost, { name: "no steps told", conclusion: "failure" }), []);
  for (const step of STEPS_ABOUT_OTHERS) assert.deepEqual(at(lost, failedAt(step)), [lost.name], step);
  assert.deepEqual(at({ ...lost, conclusion: "failure" }, failedAt(STEPS_ABOUT_OTHERS[1])), [], "a build that failed is no lost one");
  assert.deepEqual(at(lost, { name: ADVISORY_JOBS[0], conclusion: "failure" }), [lost.name]);
});

test("this workspace: both lists name the steps that read what became of another job, and the jobs whose red fails no run", () => {
  const folder = ".github/workflows";
  const watched = /workflows: \[(.+)\]/.exec(readFileSync(`${folder}/rerun-lost-jobs.yml`, "utf8"))[1].match(/[^",]+(?=")/g).filter((name) => name.trim());
  const files = readdirSync(folder).map((name) => readFileSync(`${folder}/${name}`, "utf8")).filter((text) => watched.includes(/^name: "?([^"\n]+)"?$/m.exec(text)?.[1]));
  assert.equal(files.length, watched.length);
  const jobs = files.flatMap((text) => text.split(/^ {2}(?=[a-z][\w-]*:\n)/m).slice(1));
  const steps = jobs.flatMap((job) => job.split(/^ {6}- /m).slice(1)).filter((step) => /needs\.[\w-]+\.result/.test(step) && /exit 1/.test(step));
  assert.deepEqual([...new Set(steps.map((step) => /^name: (.+)$/m.exec(step)[1]))].sort(), [...STEPS_ABOUT_OTHERS].sort());
  assert.deepEqual(jobs.filter((job) => /^ {4}continue-on-error: true$/m.test(job)).map((job) => /^ {4}name: (.+)$/m.exec(job)[1]), ADVISORY_JOBS);
});

test("a run someone cancelled is left alone", () => {
  assert.deepEqual(lostJobs({ conclusion: "cancelled", runAttempt: 1 }, [shard("cancelled")]), []);
});

test("a job no runner took is asked for again until the last attempt", () => {
  const waited = { ...shard("cancelled"), runner_name: "" };
  const at = (runAttempt, ...jobs) => lostJobs({ conclusion: "failure", runAttempt }, jobs);
  assert.deepEqual(at(2, shard("success"), waited), ["Browser suite (cancelled)"]);
  assert.deepEqual(at(LAST_ATTEMPT - 1, waited), ["Browser suite (cancelled)"]);
  assert.deepEqual(at(LAST_ATTEMPT, waited), []);
});

test("after the first attempt a job that ran is left alone, and so is what stands beside it", () => {
  const waited = { ...shard("cancelled"), runner_name: "" };
  const cutOff = { ...shard("cancelled"), runner_name: "GitHub Actions 7" };
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 2 }, [cutOff]), []);
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 2 }, [waited, shard("failure")]), []);
});

test("a run whose pull request has a newer head is outdated, and one without a pull request never is", () => {
  const pullRequest = (sha) => ({ head: { sha } });
  assert.equal(isOutdated({ head_sha: "old", pull_requests: [pullRequest("new")] }), true);
  assert.equal(isOutdated({ head_sha: "new", pull_requests: [pullRequest("new")] }), false);
  assert.equal(isOutdated({ head_sha: "main", pull_requests: [] }), false);
  assert.equal(isOutdated({ head_sha: "main" }), false);
});

test("a run red for a lost job alone is between two attempts for ten minutes, and never when it ran and failed", () => {
  const now = Date.parse("2026-12-29T05:00:00Z");
  const run = (more) => ({ status: "completed", conclusion: "failure", run_attempt: 2, updated_at: "2026-12-29T04:58:00Z", ...more });
  const lost = [{ name: "macOS", conclusion: "cancelled", runner_name: "" }];
  assert.equal(isBetweenAttempts(run(), () => lost, now), true);
  assert.equal(isBetweenAttempts(run(), () => [...lost, { name: "Linux", conclusion: "failure", runner_name: "a" }], now), false);
  for (const more of [{ status: "in_progress" }, { conclusion: "success" }, { run_attempt: LAST_ATTEMPT }, { updated_at: "2026-12-29T04:40:00Z" }]) {
    assert.equal(isBetweenAttempts(run(more), () => lost, now), false, JSON.stringify(more));
  }
});
