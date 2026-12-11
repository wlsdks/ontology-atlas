#!/usr/bin/env node
/**
 * The full-set gate of a release: the newest finished `Checks` run on the release commit that ran
 * every lane must have concluded `success`. A push to `main` plans against the commit before it or
 * reuses a train's verdict, which tested only what that change could affect, so it never counts.
 *
 * A run counts when it ran the full set: a manual run whose title says so, or a scheduled run from
 * before schedules were retired (decision 9e98e3bf); `checks.yml`'s `run-name` titles a dispatch
 * with no `compare_to`. A run still going is waited
 * for up to `--wait-minutes`; a red, absent or partial-only history refuses and prints the command
 * that starts a full run on the release tag. No flag skips it.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
const WORKFLOW = "checks.yml";
const FULL_SHA = /^[0-9a-f]{40}$/i;
const POLL_SECONDS = 60;
export const RUN_LIMIT = 30;
/** The `run-name` `checks.yml` gives a scheduled run and a dispatch with no `compare_to`. */
export const FULL_CHECKS_TITLE = "Checks: full set";

/** Cancelled and skipped runs carry no verdict, so they never hide an older one. */
const VERDICTS = new Set(["success", "failure", "timed_out", "startup_failure", "neutral", "stale"]);

/** Whether a run of `checks.yml` ran every lane. */
export function isFullSetRun(run) {
  return run?.event === "schedule" || (run?.event === "workflow_dispatch" && run?.displayTitle === FULL_CHECKS_TITLE);
}

/**
 * @param {{ runs: Array<{ databaseId: number, status: string, conclusion: string, createdAt: string, event: string, displayTitle?: string, url?: string }> }} input
 * @returns {{ ok: boolean, state: 'success' | 'running' | 'red' | 'absent', run: object | null, message: string }}
 */
export function judgeFullChecksRuns({ runs }) {
  const counted = (Array.isArray(runs) ? runs : []).filter(isFullSetRun);
  const newestFirst = [...counted].sort((a, b) => Date.parse(b?.createdAt ?? "") - Date.parse(a?.createdAt ?? ""));
  const finished = newestFirst.find((run) => run?.status === "completed" && VERDICTS.has(run?.conclusion));
  const running = newestFirst.find((run) => run?.status && run.status !== "completed");
  if (running && (!finished || Date.parse(running.createdAt) > Date.parse(finished.createdAt))) {
    return {
      ok: false,
      state: "running",
      run: running,
      message: `a full-set Checks run on this commit is still ${running.status}${running.url ? ` (${running.url})` : ""}.`,
    };
  }
  if (!finished) {
    return {
      ok: false,
      state: "absent",
      run: null,
      message: "no finished full-set Checks run exists on this commit; push runs test only what their change affects.",
    };
  }
  const where = finished.url ? ` (${finished.url})` : "";
  if (finished.conclusion !== "success") {
    return {
      ok: false,
      state: "red",
      run: finished,
      message: `the newest finished full-set Checks run on this commit concluded ${finished.conclusion}${where}.`,
    };
  }
  return { ok: true, state: "success", run: finished, message: `a full-set Checks run passed on this commit${where}.` };
}

/** The command that can turn a refused verdict green. */
export function nextStepFor({ verdict, repo, ref }) {
  if (verdict.state === "red" && verdict.run?.databaseId) {
    return `Rerun its failed jobs with: gh run rerun ${verdict.run.databaseId} --failed --repo ${repo}`;
  }
  if (verdict.state === "running") return `Wait for ${verdict.run?.url ?? "that run"} to finish.`;
  return `Start a full-set run with: gh workflow run ${WORKFLOW} --repo ${repo} --ref ${ref}`;
}

function fail(message) {
  console.error(`[release-full-checks] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = { repo: DEFAULT_REPO, sha: "", tag: "", waitMinutes: 0 };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg.startsWith("--repo=")) options.repo = arg.slice("--repo=".length).trim();
    else if (arg.startsWith("--sha=")) options.sha = arg.slice("--sha=".length).trim().toLowerCase();
    else if (arg.startsWith("--tag=")) options.tag = arg.slice("--tag=".length).trim();
    else if (arg.startsWith("--wait-minutes=")) options.waitMinutes = Number(arg.slice("--wait-minutes=".length));
    else fail(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) fail("--repo must use owner/name format.");
  if (!FULL_SHA.test(options.sha)) fail(`--sha must be a full 40-character commit SHA, got ${options.sha || "(empty)"}.`);
  if (options.tag && !/^v[0-9A-Za-z.-]+$/.test(options.tag)) fail(`--tag must be a v-prefixed tag, got ${options.tag}.`);
  if (!Number.isFinite(options.waitMinutes) || options.waitMinutes < 0) fail("--wait-minutes must be a number of minutes.");
  return options;
}

function listRuns(repo, sha) {
  const result = spawnSync(
    process.env.OATLAS_GH_BIN || "gh",
    ["run", "list", "--repo", repo, "--workflow", WORKFLOW, "--commit", sha, "--limit", String(RUN_LIMIT),
      "--json", "databaseId,status,conclusion,createdAt,url,event,displayTitle"],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.error) fail(`failed to run gh: ${result.error.message}`);
  if (result.status !== 0) fail(`gh run list --workflow ${WORKFLOW} failed: ${(result.stderr || result.stdout).trim()}`);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    return fail(`gh run list returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const deadline = Date.now() + options.waitMinutes * 60_000;
  for (;;) {
    const verdict = judgeFullChecksRuns({ runs: listRuns(options.repo, options.sha) });
    if (verdict.state === "running" && Date.now() < deadline) {
      console.log(`[release-full-checks] waiting: ${verdict.message}`);
      await new Promise((resolve) => setTimeout(resolve, POLL_SECONDS * 1000));
      continue;
    }
    if (verdict.ok) {
      console.log(`[release-full-checks] ${options.sha}: ${verdict.message}`);
      return;
    }
    const ref = options.tag || "<the release tag at this commit>";
    fail(
      `${options.sha}: ${verdict.message}\n  ${nextStepFor({ verdict, repo: options.repo, ref })}\n` +
        "A release ships only from a commit whose full Checks set passed; rerun this job once it is green.",
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
