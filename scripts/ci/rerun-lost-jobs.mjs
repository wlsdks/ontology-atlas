#!/usr/bin/env node
/**
 * Reruns the jobs GitHub cancelled inside a run nobody cancelled: a macOS job that waited without a
 * runner, or lost its runner, ends `cancelled` while its run ends `failure`. A run a person or a newer
 * push cancelled ends `cancelled` and is left alone. A job that lost its runner is rerun once; one no
 * runner ever took ran nothing, so it is asked for again up to `LAST_ATTEMPT`.
 * A newer push can also leave the older run ended `failure`, by a job that sums up the others; a
 * rerun of it would cancel the newer push's own run, so a run of an outdated head is left alone.
 */
import { execFileSync } from "node:child_process";

/** GitHub gives up on a job after 15 minutes without a runner, so an outage ends after about 90. */
export const LAST_ATTEMPT = 6;

/**
 * Whether a pull request the run was for has moved on to another head since.
 * @param {{ head_sha: string, pull_requests?: Array<{ head: { sha: string } }> }} run
 */
export function isOutdated(run) {
  return (run.pull_requests ?? []).some((pullRequest) => pullRequest.head.sha !== run.head_sha);
}

/** Steps that fail only for what became of another job (`rerun-lost-jobs.test.mjs` holds both lists to the workflows). */
export const STEPS_ABOUT_OTHERS = ["Require impact plan", "Require browser artifact", "Require the source text program", "Require every machine"];
/** Jobs whose red fails no run. */
export const ADVISORY_JOBS = ["Quarantined specs"];

const failedForAnother = (job) => job.conclusion === "failure" && STEPS_ABOUT_OTHERS.includes(job.steps?.find((step) => step.conclusion === "failure")?.name);

/**
 * Names the jobs to rerun, or none. A rerun starts every red job, so beside one that ran and failed it
 * would repeat that failure and keep its answer back. A job cut off twice is a person's to read.
 * @param {{ conclusion: string | null, runAttempt: number }} run
 * @param {Array<{ name: string, conclusion: string | null, runner_name?: string | null, steps?: Array<{ name: string, conclusion: string | null }> }>} jobs
 * @returns {string[]}
 */
export function lostJobs(run, jobs) {
  if (run.conclusion !== "failure" || run.runAttempt >= LAST_ATTEMPT) return [];
  const cancelled = jobs.filter((job) => job.conclusion === "cancelled");
  const isWithoutRunner = (job) => job.conclusion === "cancelled" && !job.runner_name;
  const red = jobs.filter((job) => !["success", "skipped"].includes(job.conclusion) && !ADVISORY_JOBS.includes(job.name) && !failedForAnother(job));
  if (!red.every(run.runAttempt > 1 ? isWithoutRunner : (job) => job.conclusion === "cancelled")) return [];
  return cancelled.map((job) => job.name);
}

/** A rerun begins within minutes of the end, so a run that stayed red longer was taken up by nobody. */
const TAKEN_UP_WITHIN_MS = 10 * 60_000;

/**
 * Whether a finished run is only between two attempts: red for lost jobs alone, and only just.
 * @param {{ status: string, conclusion: string | null, run_attempt: number, updated_at: string }} run as the GitHub API gives it
 * @param {() => Parameters<typeof lostJobs>[1]} readJobs of its latest attempt
 */
export function isBetweenAttempts(run, readJobs, now = Date.now()) {
  if (run.status !== "completed" || run.conclusion !== "failure" || now - Date.parse(run.updated_at) > TAKEN_UP_WITHIN_MS) return false;
  return lostJobs({ conclusion: run.conclusion, runAttempt: run.run_attempt }, readJobs()).length > 0;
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
  console.log(`[rerun-lost-jobs] run ${runId}: GitHub cancelled ${lost.join(", ")}; rerunning the failed jobs`);
  execFileSync("gh", ["api", "-X", "POST", `repos/${repo}/actions/runs/${runId}/rerun-failed-jobs`], { stdio: "inherit" });
}

if (import.meta.main) main();
