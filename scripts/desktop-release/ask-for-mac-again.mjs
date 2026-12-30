/**
 * Asks GitHub for another macOS runner when a job got none within a minute. GitHub offers a waiting job
 * a runner at once and then only about every five minutes, and drops it after fifteen, while each new
 * request has the same chance at once
 * (`docs/improvements/release/release-files-are-built-before-the-release.md` has the counts). So the
 * run is cancelled and its unfinished jobs are asked for again: one request at a time, never while
 * another job of the run works, and what finished stays.
 */
import { spawnSync } from "node:child_process";

import { ghJson, readRun } from "./release-files/release-files.mjs";
import { sleep } from "./release-run/programs.mjs";

const ASK_AGAIN_AFTER_MS = 60_000;
/** GitHub reruns one run 50 times at most; the last ones stay a person's. */
export const LAST_ASK = 40;
const END_LOOKS = 120;
const LOOK_EVERY_MS = 5_000;
const RERUN_TRIES = 3;

/**
 * Whether a macOS job of the run waits in vain, and cancelling the run would cut off no work.
 * @param {{ status: string, run_attempt: number }} run
 * @param {Array<{ status: string, labels?: string[], runner_name?: string | null, created_at: string }>} jobs of its latest attempt
 */
export function isLeftWithoutMac(run, jobs, now = Date.now()) {
  if (run.status === "completed" || run.run_attempt >= LAST_ASK) return false;
  if (jobs.some((job) => job.status === "in_progress" || (job.status !== "completed" && job.runner_name))) return false;
  return jobs.some((job) => job.status === "queued" && job.labels?.some((label) => label.startsWith("macos-")) && now - Date.parse(job.created_at) >= ASK_AGAIN_AFTER_MS);
}

function gh(args) {
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, { encoding: "utf8" });
  return { ok: !result.error && result.status === 0, said: (result.error?.message ?? (result.stderr || result.stdout)).trim() };
}

/** Null when GitHub did not answer: the wait goes on as if nobody had asked. */
function attemptRead(read) {
  try {
    return read();
  } catch {
    return null;
  }
}

/** The run once `isReached`, or null when it never got there. */
function waitForRun({ repo, runId, wait }, isReached) {
  for (let look = 0; look < END_LOOKS; look += 1) {
    if (look > 0) wait(LOOK_EVERY_MS);
    const run = attemptRead(() => readRun(repo, runId));
    if (run && isReached(run)) return run;
  }
  return null;
}

/**
 * True once the run's macOS job is asked for anew. It returns only when the run is under way again, so
 * no reader takes the cancelled run in between for its end; throws when GitHub cancelled it and then
 * refused to start it.
 */
export function askForMacAgain({ repo, runId, log, wait = sleep }) {
  const isWaiting = attemptRead(() => isLeftWithoutMac(readRun(repo, runId), ghJson(["api", `repos/${repo}/actions/runs/${runId}/jobs?filter=latest&per_page=100`]).jobs));
  if (!isWaiting || !gh(["run", "cancel", String(runId), "--repo", repo]).ok) return false;
  const byHand = `gh run rerun ${runId} --failed --repo ${repo}`;
  const ended = waitForRun({ repo, runId, wait }, (run) => run.status === "completed");
  if (!ended) throw new Error(`run ${runId} got no macOS runner and was cancelled, but GitHub does not end it. Once it has ended, start its macOS job yourself, then run this again: ${byHand}`);
  // A runner came at the last moment and the run ended by itself.
  if (ended.conclusion !== "cancelled") return false;
  let answer;
  for (let tried = 0; tried < RERUN_TRIES; tried += 1) {
    if (tried > 0) wait(LOOK_EVERY_MS);
    answer = gh(["run", "rerun", String(runId), "--failed", "--repo", repo]);
    if (answer.ok) break;
  }
  if (!answer.ok) throw new Error(`run ${runId} got no macOS runner and was cancelled, but GitHub did not start it again: ${answer.said}\nStart it yourself, then run this again: ${byHand}`);
  waitForRun({ repo, runId, wait }, (run) => run.status !== "completed");
  log(`run ${runId} got no macOS runner within a minute, so it is asked for again (attempt ${ended.run_attempt + 1})`);
  return true;
}
