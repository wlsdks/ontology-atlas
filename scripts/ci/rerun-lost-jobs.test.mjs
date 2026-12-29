import assert from "node:assert/strict";
import { test } from "node:test";

import { LAST_ATTEMPT, isOutdated, lostJobs } from "./rerun-lost-jobs.mjs";

const shard = (conclusion) => ({ name: `Browser suite (${conclusion})`, conclusion });

test("a failed first attempt with a job GitHub cancelled reruns that job", () => {
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 1 }, [shard("success"), shard("cancelled")]), ["Browser suite (cancelled)"]);
});

test("a run that failed only on a red job is not rerun", () => {
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 1 }, [shard("success"), shard("failure")]), []);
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
