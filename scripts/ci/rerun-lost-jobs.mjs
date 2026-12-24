#!/usr/bin/env node
/**
 * Reruns, once, the jobs GitHub cancelled inside a run nobody cancelled: a macOS job that waited
 * without a runner, or lost its runner, ends `cancelled` while its run ends `failure`. A run a
 * person or a newer push cancelled ends `cancelled` and is left alone, and so is every later attempt.
 * A newer push can also leave the older run ended `failure`, by a job that sums up the others; a
 * rerun of it would cancel the newer push's own run, so a run of an outdated head is left alone.
 */
import { execFileSync } from "node:child_process";

/** Attempts after the first that this script may start, so a lasting outage stops after one. */
export const AUTOMATIC_RERUNS = 1;

/**
 * Whether a pull request the run was for has moved on to another head since.
 * @param {{ head_sha: string, pull_requests?: Array<{ head: { sha: string } }> }} run
 */
export function isOutdated(run) {
  return (run.pull_requests ?? []).some((pullRequest) => pullRequest.head.sha !== run.head_sha);
}

/**
 * Names the jobs to rerun, or none.
 * @param {{ conclusion: string | null, runAttempt: number }} run
 * @param {Array<{ name: string, conclusion: string | null }>} jobs
 * @returns {string[]}
 */
export function lostJobs(run, jobs) {
  if (run.conclusion !== "failure" || run.runAttempt > AUTOMATIC_RERUNS) return [];
  return jobs.filter((job) => job.conclusion === "cancelled").map((job) => job.name);
}

function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const runId = process.argv.find((arg) => arg.startsWith("--run="))?.slice("--run=".length);
  if (!repo || !/^\d+$/.test(runId ?? "")) throw new Error("usage: rerun-lost-jobs.mjs --run=<id> with GITHUB_REPOSITORY set");
  const api = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8" }));
  const run = api(`repos/${repo}/actions/runs/${runId}`);
  if (isOutdated(run)) {
    console.log(`[rerun-lost-jobs] run ${runId}: its pull request has a newer head than ${run.head_sha}, whose own run counts`);
    return;
  }
  const { jobs } = api(`repos/${repo}/actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`);
  const lost = lostJobs({ conclusion: run.conclusion, runAttempt: run.run_attempt }, jobs);
  if (lost.length === 0) {
    console.log(`[rerun-lost-jobs] run ${runId} (attempt ${run.run_attempt}, ${run.conclusion}): nothing GitHub cancelled to rerun`);
    return;
  }
  console.log(`[rerun-lost-jobs] run ${runId}: GitHub cancelled ${lost.join(", ")}; rerunning the failed jobs once`);
  execFileSync("gh", ["api", "-X", "POST", `repos/${repo}/actions/runs/${runId}/rerun-failed-jobs`], { stdio: "inherit" });
}

if (import.meta.main) main();
