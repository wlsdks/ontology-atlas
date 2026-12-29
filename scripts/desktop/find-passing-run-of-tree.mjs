#!/usr/bin/env node
/**
 * Finds an earlier run of a workflow that passed every job on the same tree as this commit, so a run
 * of `main` reuses the verdict those exact files already earned instead of compiling and testing them
 * again. A pull-request run is matched by its head's tree: a head that
 * contains `main` tests that tree.
 *
 *   node scripts/desktop/find-passing-run-of-tree.mjs --workflow=<file> --tree=<sha> [--repo=owner/name]
 *     [--exclude-run=<id>] [--exclude-event=<event>] [--exempt-job=<name>]...
 *     [--require-job=<name> | --whole-rust-run=<systems>]
 *
 * `--require-job` asks for that job alone, and `--whole-rust-run` for a run that `whole-rust-run.mjs`
 * calls whole. `--exclude-event` leaves out the runs of an event that checks less than this one.
 *
 * Prints `run=<id>`, or `run=` when no such run exists or GitHub cannot be read, which makes the
 * caller run its jobs; it appends the same line to `$GITHUB_OUTPUT` when that is set.
 */
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

import { WHOLE_RUN_EVENTS, wholeRunBehind } from "./whole-rust-run.mjs";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
export const RUN_LIMIT = 40;

/**
 * The newest run whose head has `tree` and whose every job but the exempt ones concluded `success`;
 * with `requireJob`, that job; with `wholeRust`, a whole Rust run of those systems, or the one behind a run that reused it.
 * A run whose jobs were all skipped (a draft, a queued component) proves nothing and never matches.
 *
 * @param {{ runs: Array<{ databaseId: number, headSha: string }>, tree: string, treeOf: (sha: string) => string | null, jobsOf: (id: number) => Array<{ name: string, conclusion: string }>, exemptJobs?: string[], requireJob?: string | null, wholeRust?: string[] | null, dispatchTitle?: string | null }} input
 * @returns {number | null}
 */
export function passingRunOfTree({ runs, tree, treeOf, jobsOf, exemptJobs = [], requireJob = null, wholeRust = null, dispatchTitle = null, excludeEvent = null }) {
  const exempt = new Set(exemptJobs);
  for (const run of runs) {
    if (excludeEvent !== null && run.event === excludeEvent) continue;
    // A manual run may plan fewer lanes against a base it was given; only its full-set title counts.
    if (dispatchTitle !== null && run.event === "workflow_dispatch" && run.displayTitle !== dispatchTitle) continue;
    if (treeOf(run.headSha) !== tree) continue;
    if (wholeRust) {
      const behind = WHOLE_RUN_EVENTS.includes(run.event) ? wholeRunBehind(run.databaseId, jobsOf, wholeRust) : null;
      if (behind !== null) return behind;
      continue;
    }
    const judged = jobsOf(run.databaseId).filter((job) => (requireJob === null ? !exempt.has(job.name) : job.name === requireJob));
    if (judged.length > 0 && judged.every((job) => job.conclusion === "success")) return run.databaseId;
  }
  return null;
}

function parseArgs(argv) {
  const options = { repo: DEFAULT_REPO, workflow: "", tree: "", excludeRun: "", exemptJobs: [], requireJob: null, wholeRust: null, dispatchTitle: null, excludeEvent: null };
  for (const arg of argv) {
    if (arg.startsWith("--repo=")) options.repo = arg.slice("--repo=".length);
    else if (arg.startsWith("--workflow=")) options.workflow = arg.slice("--workflow=".length);
    else if (arg.startsWith("--tree=")) options.tree = arg.slice("--tree=".length).toLowerCase();
    else if (arg.startsWith("--exclude-run=")) options.excludeRun = arg.slice("--exclude-run=".length);
    else if (arg.startsWith("--exempt-job=")) options.exemptJobs.push(arg.slice("--exempt-job=".length));
    else if (arg.startsWith("--require-job=")) options.requireJob = arg.slice("--require-job=".length);
    else if (arg.startsWith("--whole-rust-run=")) options.wholeRust = arg.slice("--whole-rust-run=".length).split(",");
    else if (arg.startsWith("--exclude-event=")) options.excludeEvent = arg.slice("--exclude-event=".length);
    else if (arg.startsWith("--dispatch-title=")) options.dispatchTitle = arg.slice("--dispatch-title=".length);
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
    // Pull request runs would fill the page a whole run stands on, so each of its events is listed alone.
    const events = options.wholeRust ? WHOLE_RUN_EVENTS.map((event) => ["--event", event]) : [[]];
    const runs = events.flatMap((event) => JSON.parse(
      gh(["run", "list", "--repo", options.repo, "--workflow", options.workflow, "--status", "success", ...event,
        "--limit", String(RUN_LIMIT), "--json", "databaseId,headSha,event,displayTitle"]),
    )).filter((run) => String(run.databaseId) !== options.excludeRun);
    const trees = new Map();
    const treeOf = (sha) => {
      if (!trees.has(sha)) trees.set(sha, gh(["api", `repos/${options.repo}/commits/${sha}`, "--jq", ".commit.tree.sha"]).trim());
      return trees.get(sha);
    };
    const jobsOf = (id) => JSON.parse(gh(["run", "view", String(id), "--repo", options.repo, "--json", "jobs"])).jobs ?? [];
    const found = passingRunOfTree({ runs, tree: options.tree, treeOf, jobsOf, exemptJobs: options.exemptJobs, requireJob: options.requireJob, wholeRust: options.wholeRust, excludeEvent: options.excludeEvent, dispatchTitle: options.dispatchTitle });
    if (found) console.error(`[find-passing-run-of-tree] run ${found} passed every job on this tree`);
    report(found);
  } catch (error) {
    console.error(`[find-passing-run-of-tree] ${error instanceof Error ? error.message : String(error)}; the jobs run`);
    report(null);
  }
}

if (import.meta.main) {
  main();
}
