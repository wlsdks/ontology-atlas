#!/usr/bin/env node
/**
 * Waits until another job of this workflow run has handed over an artifact, so a lane can install and
 * prepare beside the job that builds it instead of after it. `actions/download-artifact` cannot wait.
 *
 *   node scripts/ci/wait-for-run-artifact.mjs --repo=owner/name --run-id=<id> --artifact=<name>
 *     --job=<builder job name> [--timeout-minutes=<n>]
 *
 * Exits 0 once the artifact is listed on the run or the builder job concluded `success` (the download
 * that follows then fails loudly if the artifact is missing). Exits 1 at once when the builder job
 * concluded anything else, when GitHub refuses the token, when the builder never appears, and at the
 * deadline: a builder that failed must fail the lane, never leave it waiting.
 */
import { pathToFileURL } from "node:url";

const POLL_MS = 5_000;
/** The builder is listed from the moment the run plans its jobs; a minute without it is a wrong name. */
const MISSING_JOB_MS = 60_000;
/** Consecutive unreadable answers (a 5xx or a dropped connection) tolerated before giving up. */
const TRANSIENT_ERRORS = 5;

export class WaitFailure extends Error {}

/**
 * @param {{
 *   repo: string, runId: string, artifact: string, job: string, timeoutMs: number,
 *   fetchJson: (path: string) => Promise<any>, now: () => number, sleep: (ms: number) => Promise<void>,
 *   log?: (line: string) => void,
 * }} input
 * @returns {Promise<{ via: 'artifact' | 'job' }>}
 */
export async function waitForRunArtifact({ repo, runId, artifact, job, timeoutMs, fetchJson, now, sleep, log = () => {} }) {
  const started = now();
  const run = `/repos/${repo}/actions/runs/${runId}`;
  let errors = 0;
  let announced = false;
  for (;;) {
    try {
      const listed = await fetchJson(`${run}/artifacts?name=${encodeURIComponent(artifact)}&per_page=100`);
      if ((listed?.artifacts ?? []).some((entry) => entry.name === artifact && !entry.expired)) return { via: "artifact" };
      const jobs = await fetchJson(`${run}/jobs?filter=latest&per_page=100`);
      errors = 0;
      const builder = (jobs?.jobs ?? []).find((entry) => entry.name === job);
      if (builder?.status === "completed") {
        if (builder.conclusion === "success") return { via: "job" };
        throw new WaitFailure(`${job} concluded ${builder.conclusion}, so ${artifact} will never arrive`);
      }
      if (!builder && now() - started >= MISSING_JOB_MS) {
        throw new WaitFailure(`run ${runId} has no job named ${job}`);
      }
      if (!announced) {
        log(`waiting for ${job} to hand over ${artifact} (${builder?.status ?? "not listed yet"})`);
        announced = true;
      }
    } catch (error) {
      if (error instanceof WaitFailure || error?.permanent) throw error;
      if (Number.isFinite(error?.retryAfterMs)) {
        const pauseMs = Math.max(POLL_MS, error.retryAfterMs);
        if (now() + pauseMs - started >= timeoutMs) {
          throw new WaitFailure(`GitHub's rate limit outlasts the ${Math.round(timeoutMs / 60_000)}-minute wait for ${artifact}`);
        }
        log(`rate limited; reading run ${runId} again in ${Math.ceil(pauseMs / 1000)} s`);
        await sleep(pauseMs);
        continue;
      }
      errors += 1;
      log(`could not read run ${runId}: ${error instanceof Error ? error.message : String(error)}`);
      if (errors >= TRANSIENT_ERRORS) throw new WaitFailure(`GitHub did not answer ${errors} times in a row`);
    }
    if (now() - started >= timeoutMs) {
      throw new WaitFailure(`${artifact} did not arrive within ${Math.round(timeoutMs / 60_000)} minutes`);
    }
    await sleep(POLL_MS);
  }
}

/**
 * How long GitHub asks a rate-limited client to wait (`retry-after`, or the reset of an exhausted
 * quota), in milliseconds; null when the answer is no rate limit.
 */
export function rateLimitWaitMs(response, nowMs) {
  const retryAfter = Number(response.headers?.get("retry-after"));
  if (response.headers?.get("retry-after") && Number.isFinite(retryAfter)) return Math.max(0, retryAfter * 1000);
  if (response.headers?.get("x-ratelimit-remaining") === "0") {
    const resetSeconds = Number(response.headers.get("x-ratelimit-reset"));
    if (Number.isFinite(resetSeconds)) return Math.max(0, resetSeconds * 1000 - nowMs);
  }
  return null;
}

/**
 * A GitHub REST reader. A rate limit (a 403 or 429 that says when to come back) carries its wait;
 * any other 4xx but 429 is permanent, since no retry changes the answer.
 */
export function githubFetchJson({ token, apiUrl = "https://api.github.com", fetchImpl = fetch, now = Date.now }) {
  return async (path) => {
    const response = await fetchImpl(`${apiUrl}${path}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" },
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) return response.json();
    const error = new Error(`GET ${path} answered ${response.status}`);
    const waitMs = response.status === 403 || response.status === 429 ? rateLimitWaitMs(response, now()) : null;
    if (waitMs !== null) error.retryAfterMs = waitMs;
    else error.permanent = response.status >= 400 && response.status < 500 && response.status !== 429;
    throw error;
  };
}

function parseArgs(argv) {
  const options = { repo: "", runId: "", artifact: "", job: "", timeoutMinutes: 15 };
  for (const arg of argv) {
    if (arg.startsWith("--repo=")) options.repo = arg.slice("--repo=".length);
    else if (arg.startsWith("--run-id=")) options.runId = arg.slice("--run-id=".length);
    else if (arg.startsWith("--artifact=")) options.artifact = arg.slice("--artifact=".length);
    else if (arg.startsWith("--job=")) options.job = arg.slice("--job=".length);
    else if (arg.startsWith("--timeout-minutes=")) options.timeoutMinutes = Number(arg.slice("--timeout-minutes=".length));
    else throw new WaitFailure(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) throw new WaitFailure("--repo must use owner/name format.");
  if (!/^\d+$/.test(options.runId)) throw new WaitFailure("--run-id must be a workflow run id.");
  if (!options.artifact || !options.job) throw new WaitFailure("--artifact and --job are required.");
  if (!(options.timeoutMinutes > 0)) throw new WaitFailure("--timeout-minutes must be a positive number.");
  return options;
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    if (!token) throw new WaitFailure("GH_TOKEN is not set.");
    const { via } = await waitForRunArtifact({
      ...options,
      timeoutMs: options.timeoutMinutes * 60_000,
      fetchJson: githubFetchJson({ token, apiUrl: process.env.GITHUB_API_URL || undefined }),
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log: (line) => console.log(`[wait-for-run-artifact] ${line}`),
    });
    console.log(`[wait-for-run-artifact] ${options.artifact} is ready (${via === "artifact" ? "listed on the run" : `${options.job} passed`})`);
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
