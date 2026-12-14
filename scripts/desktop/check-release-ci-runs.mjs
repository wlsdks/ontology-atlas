#!/usr/bin/env node
/**
 * The CI gate of a release: the newest finished `Checks`, `Windows x64 Beta Check` and `Linux App
 * Check` runs on the release commit must each have concluded `success`. The release
 * builds and tests the artifact; the code's tests ran on this commit before the tag, so the release
 * reads their verdict instead of running them again (`docs/records/decisions/2026-11-30-release-reads-ci-verdicts-2b2600a6-f317-4dc5-9291-04ad46bb220e.md`).
 *
 * Only runs this repository started count, as in `desktop:release-browser-gate`. `Checks` counts its
 * push runs; a push runs only its affected lanes, so `check-release-full-checks.mjs` separately
 * requires a full-set run on the commit. The Linux lane checks the whole app crate on every run.
 * While a counted run is still going the gate waits for it, up to `--wait-minutes`.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
const FULL_SHA = /^[0-9a-f]{40}$/i;
export const RUN_LIMIT = 30;
const POLL_SECONDS = 60;

/** Each workflow whose verdict a release needs, and the events whose runs speak for the whole workflow. */
export const RELEASE_CI_WORKFLOWS = Object.freeze([
  Object.freeze({ file: "checks.yml", label: "Checks", events: new Set(["push"]) }),
  Object.freeze({
    file: "windows-beta-check.yml",
    label: "Windows x64 Beta Check",
    // A push tests only the crates its change selects; a manual run selects every crate.
    events: new Set(["workflow_dispatch"]),
  }),
  Object.freeze({
    file: "linux-check.yml",
    label: "Linux App Check",
    // Every run checks the whole app crate, so a push that reused a passing run of its tree carries
    // that verdict; a commit its path filter skipped needs a manual run.
    events: new Set(["push", "workflow_dispatch"]),
  }),
]);

/** Cancelled and skipped runs carry no verdict, so they never hide an older one. */
const VERDICTS = new Set(["success", "failure", "timed_out", "startup_failure", "neutral", "stale"]);

/**
 * @param {{ runs: Array<{ databaseId: number, status: string, conclusion: string, createdAt: string, url?: string, event: string }>, workflow: { label: string, events: Set<string> } }} input
 * @returns {{ ok: boolean, state: 'success' | 'running' | 'red' | 'absent', run: object | null, message: string }}
 */
export function judgeWorkflowRuns({ runs, workflow }) {
  const counted = (Array.isArray(runs) ? runs : []).filter((run) => workflow.events.has(run?.event));
  const newestFirst = [...counted].sort(
    (a, b) => Date.parse(b?.createdAt ?? "") - Date.parse(a?.createdAt ?? ""),
  );
  const finished = newestFirst.find((run) => run?.status === "completed" && VERDICTS.has(run?.conclusion));
  if (!finished) {
    const running = newestFirst.find((run) => run?.status && run.status !== "completed");
    if (running) {
      return {
        ok: false,
        state: "running",
        run: running,
        message: `${workflow.label} on this commit is still ${running.status}${running.url ? ` (${running.url})` : ""}.`,
      };
    }
    return { ok: false, state: "absent", run: null, message: `no finished ${workflow.label} run exists on this commit.` };
  }
  const where = finished.url ? ` (${finished.url})` : "";
  if (finished.conclusion !== "success") {
    return {
      ok: false,
      state: "red",
      run: finished,
      message: `the newest finished ${workflow.label} run on this commit concluded ${finished.conclusion}${where}.`,
    };
  }
  return { ok: true, state: "success", run: finished, message: `${workflow.label} passed on this commit${where}.` };
}

/**
 * The command that can turn a refused verdict green. A red run is rerun in place, which keeps the event
 * that made it count; a manual run is offered only where the gate counts one.
 *
 * @param {{ workflow: { file: string, events: Set<string> }, verdict: { state: string, run: { databaseId?: number, url?: string } | null }, repo: string, ref: string }} input
 */
export function nextStepFor({ workflow, verdict, repo, ref }) {
  if (verdict.state === "red" && verdict.run?.databaseId) {
    return `Rerun its failed jobs with: gh run rerun ${verdict.run.databaseId} --failed --repo ${repo}`;
  }
  if (verdict.state === "running") return `Wait for ${verdict.run?.url ?? "that run"} to finish.`;
  if (workflow.events.has("workflow_dispatch")) {
    return `Start a run with: gh workflow run ${workflow.file} --repo ${repo} --ref ${ref}`;
  }
  return "Wait for the push run on this commit; a manual run of this workflow does not count.";
}

function fail(message) {
  console.error(`[release-ci-runs] ${message}`);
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

function listRuns(repo, file, sha) {
  const result = spawnSync(
    process.env.OATLAS_GH_BIN || "gh",
    ["run", "list", "--repo", repo, "--workflow", file, "--commit", sha, "--limit", String(RUN_LIMIT),
      "--json", "databaseId,status,conclusion,createdAt,url,event"],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.error) fail(`failed to run gh: ${result.error.message}`);
  if (result.status !== 0) fail(`gh run list --workflow ${file} failed: ${(result.stderr || result.stdout).trim()}`);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    fail(`gh run list returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const deadline = Date.now() + options.waitMinutes * 60_000;
  for (;;) {
    const verdicts = RELEASE_CI_WORKFLOWS.map((workflow) => ({
      workflow,
      verdict: judgeWorkflowRuns({ runs: listRuns(options.repo, workflow.file, options.sha), workflow }),
    }));
    const waiting = verdicts.filter(({ verdict }) => verdict.state === "running");
    if (waiting.length > 0 && Date.now() < deadline) {
      for (const { verdict } of waiting) console.log(`[release-ci-runs] waiting: ${verdict.message}`);
      await new Promise((resolve) => setTimeout(resolve, POLL_SECONDS * 1000));
      continue;
    }
    const refused = verdicts.filter(({ verdict }) => !verdict.ok);
    for (const { verdict } of verdicts.filter(({ verdict }) => verdict.ok)) {
      console.log(`[release-ci-runs] ${options.sha}: ${verdict.message}`);
    }
    if (refused.length === 0) return;
    const ref = options.tag || "<the release tag at this commit>";
    fail(
      refused
        .map(({ workflow, verdict }) =>
          `${options.sha}: ${verdict.message}\n  ${nextStepFor({ workflow, verdict, repo: options.repo, ref })}`,
        )
        .join("\n") + "\nA release ships only from a commit whose CI passed; rerun this job once the runs are green.",
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
