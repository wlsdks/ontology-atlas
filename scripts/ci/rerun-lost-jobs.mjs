#!/usr/bin/env node
/**
 * Reruns, once, the jobs GitHub cancelled inside a run nobody cancelled: a macOS job that waited
 * without a runner, or lost its runner, ends `cancelled` while its run ends `failure`. A run a
 * person or a newer push cancelled ends `cancelled` and is left alone, and so is every later attempt.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Attempts after the first that this script may start, so a lasting outage stops after one. */
export const AUTOMATIC_RERUNS = 1;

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
  const { jobs } = api(`repos/${repo}/actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`);
  const lost = lostJobs({ conclusion: run.conclusion, runAttempt: run.run_attempt }, jobs);
  if (lost.length === 0) {
    console.log(`[rerun-lost-jobs] run ${runId} (attempt ${run.run_attempt}, ${run.conclusion}): nothing GitHub cancelled to rerun`);
    return;
  }
  console.log(`[rerun-lost-jobs] run ${runId}: GitHub cancelled ${lost.join(", ")}; rerunning the failed jobs once`);
  execFileSync("gh", ["api", "-X", "POST", `repos/${repo}/actions/runs/${runId}/rerun-failed-jobs`], { stdio: "inherit" });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
