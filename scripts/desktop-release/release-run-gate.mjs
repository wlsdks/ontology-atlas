/**
 * The arguments, run reading and waiting shared by the release gates that read CI verdicts on the
 * release commit or on another commit with its exact Git tree. It sits beside them because the release job checks out only their two folders.
 */
import { spawnSync } from "node:child_process";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
const FULL_SHA = /^[0-9a-f]{40}$/i;
const RUN_LIMIT = 30;
const POLL_SECONDS = 60;

/** Cancelled and skipped runs carry no verdict, so they never hide an older one. */
const VERDICTS = new Set(["success", "failure", "timed_out", "startup_failure", "neutral", "stale"]);

/** A gate's way out: the message under its prefix on stderr, then exit 1. */
export function failUnder(prefix) {
  return (message) => {
    console.error(`[${prefix}] ${message}`);
    process.exit(1);
  };
}

/** `--repo`, `--sha`, `--tree`, `--tag` and `--wait-minutes`; anything else or a malformed value fails. */
export function parseGateArgs(argv, fail) {
  const options = { repo: DEFAULT_REPO, sha: "", tree: "", tag: "", waitMinutes: 0 };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg.startsWith("--repo=")) options.repo = arg.slice("--repo=".length).trim();
    else if (arg.startsWith("--sha=")) options.sha = arg.slice("--sha=".length).trim().toLowerCase();
    else if (arg.startsWith("--tree=")) options.tree = arg.slice("--tree=".length).trim().toLowerCase();
    else if (arg.startsWith("--tag=")) options.tag = arg.slice("--tag=".length).trim();
    else if (arg.startsWith("--wait-minutes=")) options.waitMinutes = Number(arg.slice("--wait-minutes=".length));
    else fail(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) fail("--repo must use owner/name format.");
  if (!FULL_SHA.test(options.sha)) fail(`--sha must be a full 40-character commit SHA, got ${options.sha || "(empty)"}.`);
  if (options.tree && !FULL_SHA.test(options.tree)) fail(`--tree must be a full 40-character Git tree id, got ${options.tree}.`);
  if (options.tag && !/^v[0-9A-Za-z.-]+$/.test(options.tag)) fail(`--tag must be a v-prefixed tag, got ${options.tag}.`);
  if (!Number.isFinite(options.waitMinutes) || options.waitMinutes < 0) fail("--wait-minutes must be a number of minutes.");
  return options;
}

function readGhJson(args, fail) {
  const named = `gh ${args.slice(0, 2).join(" ")}`;
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) return fail(`failed to run gh: ${result.error.message}`);
  if (result.status !== 0) return fail(`${named} failed: ${(result.stderr || result.stdout).trim()}`);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    return fail(`${named} returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * The runs of `workflow` on `sha` with the `fields` the gate reads, through `gh` or `OATLAS_GH_BIN`.
 * With `event`, only the runs it started, so another event's runs cannot fill the page.
 * With `tree`, also the manual runs on other commits that hold that tree (`sameTreeRuns`).
 */
export function listWorkflowRuns({ repo, workflow, sha, tree = "", event = "", fields, fail }) {
  const onCommit = readGhJson(
    ["run", "list", "--repo", repo, "--workflow", workflow, "--commit", sha, ...(event ? ["--event", event] : []), "--limit", String(RUN_LIMIT), "--json", fields],
    fail,
  );
  if (!tree) return onCommit;
  const listed = readGhJson(
    ["api", `repos/${repo}/actions/workflows/${workflow}/runs?event=workflow_dispatch&per_page=100`],
    fail,
  );
  return [...onCommit, ...sameTreeRuns({ runs: listed?.workflow_runs, repo, sha, tree })];
}

/**
 * Manual runs of this repository on another commit whose Git tree is the release's, in the shape of
 * `gh run list`. A tree id names every file, the workflow and the lock files included, so such a run
 * tested the release's files; the version branch before its merge is the usual one. Only a dispatch
 * counts: it needs write access, where a pull request from a fork can carry any tree.
 */
export function sameTreeRuns({ runs, repo, sha, tree }) {
  return (Array.isArray(runs) ? runs : [])
    .filter((run) =>
      run?.event === "workflow_dispatch" && run.head_repository?.full_name === repo &&
      run.head_commit?.tree_id === tree && run.head_sha !== sha)
    .map((run) => ({
      databaseId: run.id,
      status: run.status,
      conclusion: run.conclusion ?? "",
      createdAt: run.created_at,
      // Read by a person in the verdict, so it says which commit the run was on.
      url: `${run.html_url} on ${String(run.head_sha).slice(0, 12)}, the same Git tree`,
      event: run.event,
      displayTitle: run.display_title,
      headSha: run.head_sha,
    }));
}

/** The jobs of run `id` on its latest attempt, each with its steps. */
export function listRunJobs({ repo, id, fail }) {
  return readGhJson(["run", "view", String(id), "--repo", repo, "--json", "jobs"], fail)?.jobs ?? [];
}

/** Of the runs `counts` keeps: the newest that finished with a verdict, and the newest still going. */
export function newestCountedRuns(runs, counts) {
  const newestFirst = (Array.isArray(runs) ? runs : [])
    .filter(counts)
    .sort((a, b) => Date.parse(b?.createdAt ?? "") - Date.parse(a?.createdAt ?? ""));
  return {
    finished: newestFirst.find((run) => run?.status === "completed" && VERDICTS.has(run?.conclusion)),
    running: newestFirst.find((run) => run?.status && run.status !== "completed"),
  };
}

/**
 * The step for a red run (rerun it in place, which keeps the event that made it count) or a running
 * one; null for the rest, whose step each gate names itself.
 */
export function rerunOrWaitStep({ verdict, repo }) {
  if (verdict.state === "red" && verdict.run?.databaseId) {
    return `Rerun its failed jobs with: gh run rerun ${verdict.run.databaseId} --failed --repo ${repo}`;
  }
  if (verdict.state === "running") return `Wait for ${verdict.run?.url ?? "that run"} to finish.`;
  return null;
}

/**
 * Reads `{ verdict }` entries until none is running or `waitMinutes` have passed, naming each run it
 * waits for under `prefix`, and returns the last reading.
 */
export async function readUntilSettled({ read, waitMinutes, prefix }) {
  const deadline = Date.now() + waitMinutes * 60_000;
  for (;;) {
    const entries = read();
    const waiting = entries.filter(({ verdict }) => verdict.state === "running");
    if (waiting.length === 0 || Date.now() >= deadline) return entries;
    for (const { verdict } of waiting) console.log(`[${prefix}] waiting: ${verdict.message}`);
    await new Promise((resolve) => setTimeout(resolve, POLL_SECONDS * 1000));
  }
}
