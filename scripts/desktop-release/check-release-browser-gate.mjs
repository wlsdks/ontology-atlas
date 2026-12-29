#!/usr/bin/env node
/**
 * The browser gate of a stable release: the newest finished `e2e.yml` run on the release commit must
 * be a whole run that concluded `success`. With `--tree`, a manual run on another commit with that
 * exact Git tree counts too, and so does one on an older commit when only tests of other runners changed since. A run still going, a red run, a partial run, a run whose
 * evidence expired and no run at all each refuse and print the command that starts a whole run.
 * No flag skips it.
 *
 * Only runs this repository started count: a push to main, the nightly run on main and a manual dispatch. A pull request from a fork can carry the release commit as its head, so its runs are
 * never read. A run is whole when its title says so (`e2e.yml` `run-name`, durable) or, for a run
 * started before that title existed, when its shards uploaded `playwright-timings-full-*`; those
 * artifacts expire after the repository's one-day retention.
 */
import { spawnSync } from "node:child_process";

import { UNTOUCHED_BY } from "./later-changes.mjs";
import { listWorkflowRuns } from "./release-run-gate.mjs";
import { WHOLE_RUN_TITLE, fullBrowserRunKind } from "../lib/landing/pr-land/main-health.mjs";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
const WORKFLOW = "e2e.yml";
const FULL_SHA = /^[0-9a-f]{40}$/i;
/** The `run-name` `e2e.yml` gives a dispatch with no `plan_from`. */
export { WHOLE_RUN_TITLE };
/** A run on an older commit stands while only these changed since. */
export const BROWSER_SUITE_IGNORES = UNTOUCHED_BY.browserSuite;
/** Runs this repository started; a pull-request or merge-group run never counts. */
export const COUNTED_EVENTS = new Set(["push", "schedule", "workflow_dispatch"]);

function printHelp() {
  console.log(`Usage: pnpm desktop:release-browser-gate -- --sha=COMMIT [--tree=TREE] [--tag=vX.Y.Z] [--repo=${DEFAULT_REPO}]

Passes only when the newest finished ${WORKFLOW} run on COMMIT, among push
and workflow_dispatch runs, is a whole run that concluded success.
Its title "${WHOLE_RUN_TITLE}" marks it whole; a run without that title counts
only while its playwright-timings-full-* artifacts exist. A running, red,
partial, expired or absent run refuses, and the refusal prints the dispatch
command for a whole run. --tag names the ref that command uses. --tree also
counts a manual run on another commit that holds that exact Git tree, or on an
older one when only unit, contract and Rust tests changed since.
`);
}

/** Cancelled and skipped runs carry no verdict, so they never hide an older one. */
const VERDICTS = new Set(["success", "failure", "timed_out", "startup_failure", "neutral", "stale"]);

/**
 * @param {{ runs: Array<{ databaseId: number, status: string, conclusion: string, createdAt: string, displayTitle?: string, url?: string, event: string }>, artifactsOf: (id: number) => string[] }} input
 * @returns {{ ok: boolean, state: 'success' | 'running' | 'red' | 'partial' | 'expired' | 'absent', run: object | null, message: string }}
 */
export function judgeBrowserRuns({ runs, artifactsOf }) {
  const counted = (Array.isArray(runs) ? runs : []).filter((run) => COUNTED_EVENTS.has(run?.event));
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
        message: `the browser suite on this commit is still ${running.status}${running.url ? ` (${running.url})` : ""}; wait for it to finish, then run the gate again.`,
      };
    }
    return { ok: false, state: "absent", run: null, message: "no finished browser-suite run exists on this commit." };
  }
  const where = finished.url ? ` (${finished.url})` : "";
  if (finished.conclusion !== "success") {
    return {
      ok: false,
      state: "red",
      run: finished,
      message: `the newest finished browser-suite run on this commit concluded ${finished.conclusion}${where}. Fix it, or quarantine the failing spec with that run as evidence, then run the suite again.`,
    };
  }
  if (finished.displayTitle === WHOLE_RUN_TITLE) {
    return {
      ok: true,
      state: "success",
      run: finished,
      message: `the newest finished browser-suite run on this commit is a whole run and passed${where}.`,
    };
  }
  const artifacts = artifactsOf(finished.databaseId);
  if (artifacts.length === 0) {
    return {
      ok: false,
      state: "expired",
      run: finished,
      message: `the newest finished browser-suite run on this commit passed${where}, but its title does not mark a whole run and its artifacts have expired, so nothing shows what it ran.`,
    };
  }
  if (fullBrowserRunKind(finished.conclusion, artifacts) !== "full") {
    return {
      ok: false,
      state: "partial",
      run: finished,
      message: `the newest finished browser-suite run on this commit was green but ran only part of the suite${where}.`,
    };
  }
  return {
    ok: true,
    state: "success",
    run: finished,
    message: `the newest finished browser-suite run on this commit ran the whole suite and passed${where}.`,
  };
}

function fail(message) {
  console.error(`[release-browser-gate] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = { repo: DEFAULT_REPO, sha: "", tree: "", tag: "" };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
    if (arg.startsWith("--repo=")) options.repo = arg.slice("--repo=".length).trim();
    else if (arg.startsWith("--sha=")) options.sha = arg.slice("--sha=".length).trim().toLowerCase();
    else if (arg.startsWith("--tree=")) options.tree = arg.slice("--tree=".length).trim().toLowerCase();
    else if (arg.startsWith("--tag=")) options.tag = arg.slice("--tag=".length).trim();
    else fail(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) fail("--repo must use owner/name format.");
  if (!FULL_SHA.test(options.sha)) fail(`--sha must be a full 40-character commit SHA, got ${options.sha || "(empty)"}.`);
  if (options.tree && !FULL_SHA.test(options.tree)) fail(`--tree must be a full 40-character Git tree id, got ${options.tree}.`);
  if (options.tag && !/^v[0-9A-Za-z.-]+$/.test(options.tag)) fail(`--tag must be a v-prefixed tag, got ${options.tag}.`);
  return options;
}

function gh(args) {
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) fail(`failed to run gh ${args.join(" ")}: ${result.error.message}`);
  if (result.status !== 0) fail(`gh ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const runs = listWorkflowRuns({
    repo: options.repo,
    workflow: WORKFLOW,
    sha: options.sha,
    tree: options.tree,
    isHarmless: BROWSER_SUITE_IGNORES,
    fail,
  });
  const artifactsOf = (id) =>
    gh(["api", `repos/${options.repo}/actions/runs/${id}/artifacts?per_page=100`, "--jq", ".artifacts[].name"])
      .split("\n")
      .filter(Boolean);
  const verdict = judgeBrowserRuns({ runs, artifactsOf });
  if (verdict.ok) {
    console.log(`[release-browser-gate] ${options.sha}: ${verdict.message}`);
    return;
  }
  const ref = options.tag || "<the release tag at this commit>";
  fail(
    `${options.sha}: ${verdict.message}\n` +
      "A stable release publishes only over a whole green browser run on its own commit. Start one with:\n" +
      `  gh workflow run ${WORKFLOW} --repo ${options.repo} --ref ${ref}`,
  );
}

if (import.meta.main) {
  main();
}
