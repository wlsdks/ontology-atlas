#!/usr/bin/env node
/**
 * Finds an earlier run of a workflow that passed every job on the same tree as this commit, so a push
 * to `main` reuses the verdict its pull request or train already earned on those exact files instead
 * of compiling and testing them again. A pull-request run is matched by its head's tree: a head that
 * contains `main` (as `pnpm pr:land` makes it) tests that tree.
 *
 *   node scripts/desktop/find-passing-run-of-tree.mjs --workflow=<file> --tree=<sha> [--repo=owner/name]
 *     [--exclude-run=<id>]  [--exempt-job=<name>]... [--event=<name>]
 *
 * `--event` counts only runs that event started.
 *
 * Prints `run=<id>`, or `run=` when no such run exists or GitHub cannot be read, which makes the
 * caller run its jobs; it appends the same line to `$GITHUB_OUTPUT` when that is set.
 */
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
export const RUN_LIMIT = 40;

/**
 * The step a Rust job in `windows-beta-check.yml` runs only on a push whose plan left it idle: it
 * looks up main's Rust cache and, when the exact key is missing, compiles to refresh it, testing
 * nothing. A job that ran it passed no test, so it is judged as skipped.
 */
export const CACHE_REFRESH_STEP = "Look up this job's Rust cache on main";

/**
 * A job's conclusion as a verdict: `skipped` for a job that only refreshed main's Rust cache.
 *
 * @param {{ conclusion: string, steps?: Array<{ name: string, conclusion: string | null }> }} job
 */
export function verdictOfJob(job) {
  const refreshed = (job.steps ?? []).some(
    (step) => step.name === CACHE_REFRESH_STEP && step.conclusion !== null && step.conclusion !== "skipped",
  );
  return refreshed ? "skipped" : job.conclusion;
}

/**
 * The newest run whose head has `tree` and whose every job but the exempt ones concluded `success`.
 * A run whose jobs were all skipped (a draft, a queued component) proves nothing and never matches,
 * and neither does a job that only refreshed a cache (`verdictOfJob`).
 *
 * @param {{ runs: Array<{ databaseId: number, headSha: string }>, tree: string, treeOf: (sha: string) => string | null, jobsOf: (id: number) => Array<{ name: string, conclusion: string, steps?: Array<{ name: string, conclusion: string | null }> }>, exemptJobs?: string[] }} input
 * @returns {number | null}
 */
export function passingRunOfTree({ runs, tree, treeOf, jobsOf, exemptJobs = [], dispatchTitle = null }) {
  const exempt = new Set(exemptJobs);
  for (const run of runs) {
    // A manual run may plan fewer lanes against a base it was given; only its full-set title counts.
    if (dispatchTitle !== null && run.event === "workflow_dispatch" && run.displayTitle !== dispatchTitle) continue;
    if (treeOf(run.headSha) !== tree) continue;
    const judged = jobsOf(run.databaseId).filter((job) => !exempt.has(job.name));
    if (judged.length > 0 && judged.every((job) => verdictOfJob(job) === "success")) return run.databaseId;
  }
  return null;
}

function parseArgs(argv) {
  const options = { repo: DEFAULT_REPO, workflow: "", tree: "", excludeRun: "", exemptJobs: [], dispatchTitle: null, event: "" };
  for (const arg of argv) {
    if (arg.startsWith("--repo=")) options.repo = arg.slice("--repo=".length);
    else if (arg.startsWith("--workflow=")) options.workflow = arg.slice("--workflow=".length);
    else if (arg.startsWith("--tree=")) options.tree = arg.slice("--tree=".length).toLowerCase();
    else if (arg.startsWith("--exclude-run=")) options.excludeRun = arg.slice("--exclude-run=".length);
    else if (arg.startsWith("--exempt-job=")) options.exemptJobs.push(arg.slice("--exempt-job=".length));
    else if (arg.startsWith("--dispatch-title=")) options.dispatchTitle = arg.slice("--dispatch-title=".length);
    else if (arg.startsWith("--event=")) options.event = arg.slice("--event=".length);
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) throw new Error("--repo must use owner/name format.");
  if (!/^[\w.-]+\.ya?ml$/.test(options.workflow)) throw new Error("--workflow must name a workflow file.");
  if (!/^[0-9a-f]{40}$/.test(options.tree)) throw new Error("--tree must be a full tree SHA.");
  return options;
}

function gh(args) {
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${(result.error?.message ?? result.stderr ?? "").trim()}`);
  }
  return result.stdout;
}

function report(runId) {
  const line = `run=${runId ?? ""}`;
  console.log(line);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  try {
    const runs = JSON.parse(
      gh(["run", "list", "--repo", options.repo, "--workflow", options.workflow, "--status", "success",
        ...(options.event ? ["--event", options.event] : []),
        "--limit", String(RUN_LIMIT), "--json", "databaseId,headSha,event,displayTitle"]),
    ).filter((run) => String(run.databaseId) !== options.excludeRun);
    const trees = new Map();
    const treeOf = (sha) => {
      if (!trees.has(sha)) trees.set(sha, gh(["api", `repos/${options.repo}/commits/${sha}`, "--jq", ".commit.tree.sha"]).trim());
      return trees.get(sha);
    };
    const jobsOf = (id) => JSON.parse(gh(["run", "view", String(id), "--repo", options.repo, "--json", "jobs"])).jobs ?? [];
    const found = passingRunOfTree({ runs, tree: options.tree, treeOf, jobsOf, exemptJobs: options.exemptJobs, dispatchTitle: options.dispatchTitle });
    if (found) console.error(`[find-passing-run-of-tree] run ${found} passed every job on this tree`);
    report(found);
  } catch (error) {
    console.error(`[find-passing-run-of-tree] ${error instanceof Error ? error.message : String(error)}; the jobs run`);
    report(null);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
