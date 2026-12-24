import assert from "node:assert/strict";
import { test } from "node:test";

import { isOutdated, lostJobs } from "./rerun-lost-jobs.mjs";

const shard = (conclusion) => ({ name: `Browser suite (macOS ${conclusion})`, conclusion });

test("a failed first attempt with a job GitHub cancelled reruns that job", () => {
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 1 }, [shard("success"), shard("cancelled")]), ["Browser suite (macOS cancelled)"]);
});

test("a run that failed only on a red job is not rerun", () => {
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 1 }, [shard("success"), shard("failure")]), []);
});

test("a run someone cancelled is left alone", () => {
  assert.deepEqual(lostJobs({ conclusion: "cancelled", runAttempt: 1 }, [shard("cancelled")]), []);
});

test("an attempt after the automatic rerun is left alone", () => {
  assert.deepEqual(lostJobs({ conclusion: "failure", runAttempt: 2 }, [shard("cancelled")]), []);
});

test("a run whose pull request has a newer head is outdated, and one without a pull request never is", () => {
  const pullRequest = (sha) => ({ head: { sha } });
  assert.equal(isOutdated({ head_sha: "old", pull_requests: [pullRequest("new")] }), true);
  assert.equal(isOutdated({ head_sha: "new", pull_requests: [pullRequest("new")] }), false);
  assert.equal(isOutdated({ head_sha: "main", pull_requests: [] }), false);
  assert.equal(isOutdated({ head_sha: "main" }), false);
});
