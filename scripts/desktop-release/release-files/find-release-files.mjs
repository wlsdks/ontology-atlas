#!/usr/bin/env node
/**
 * Finds a finished run of `build-release-files.yml` whose files this release may take: of a commit in
 * its history with nothing after it that ships, and with every artifact still kept. Prints `run=<id>`, or `run=` when there is
 * none, and appends it to `$GITHUB_OUTPUT`; an empty answer makes the release build them itself, so
 * every doubt ends there. Such a run still going is waited for, and a question GitHub did not
 * answer is asked again, both up to the deadline.
 *
 *   node scripts/desktop-release/release-files/find-release-files.mjs --sha=<commit> --tree=<tree> [--channel=stable|beta] [--wait-minutes=<n>]
 */
import { appendFileSync } from "node:fs";

import {
  CHANNEL,
  FILES_WORKFLOW,
  OBJECT_ID,
  REPO,
  expectedReleaseFiles,
  ghJson,
  isAboutToRerun,
  parseOptions,
  readLaterChanges,
  runProblems,
} from "./release-files.mjs";

const POLL_MS = 30_000;
/** The artifact names do not depend on the version. */
const ARTIFACTS = Object.keys(expectedReleaseFiles("0.0.0"));

/** Runs of another tree cost questions to GitHub each, and a repair follows its build within a few. */
const ASKED_RUNS = 10;

/** Those that built the release's own tree first, then the newest others. */
function inTurn(runs, tree) {
  const newest = runs.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const isSame = (run) => run?.head_commit?.tree_id === tree;
  return [...newest.filter(isSame), ...newest.filter((run) => !isSame(run)).slice(0, ASKED_RUNS)];
}

/** The newest run that may supply the release, and whether one that still could is going. */
export function chooseRun({ runs, repo, tree, sha, laterChanges, artifactsOf, isRerunning = () => false, log = () => {} }) {
  let going = null;
  for (const run of inTurn(runs, tree)) {
    const isGoing = run.status !== "completed" || isRerunning(run);
    const problems = runProblems(isGoing ? { ...run, status: "completed", conclusion: "success" } : run, { repo, tree });
    if (problems.length === 0 && run.head_sha !== sha) problems.push(...laterChanges(run.head_sha));
    if (isGoing) {
      if (problems.length === 0) going ??= run;
      continue;
    }
    if (problems.length === 0) {
      const kept = new Set(artifactsOf(run.id));
      const gone = ARTIFACTS.filter((name) => !kept.has(name));
      if (gone.length > 0) problems.push(`it no longer keeps ${gone.join(", ")}`);
    }
    if (problems.length === 0) return { run, going: null };
    log(`run ${run.id} is not taken: ${problems.join("; ")}`);
  }
  return { run: null, going };
}

/** What `chooseRun` asks GitHub: the workflow's manual runs, what changed up to `sha`, a run's kept artifacts, and whether one is about to start again. */
export function readRunsOfFiles({ repo, sha, channel }) {
  return {
    runs: ghJson(["api", `repos/${repo}/actions/workflows/${FILES_WORKFLOW}/runs?event=workflow_dispatch&per_page=100`]).workflow_runs ?? [],
    laterChanges: (from) => readLaterChanges({ repo, from, to: sha, channel }),
    artifactsOf: (id) =>
      (ghJson(["api", `repos/${repo}/actions/runs/${id}/artifacts?per_page=100`]).artifacts ?? [])
        .filter((artifact) => !artifact.expired)
        .map((artifact) => artifact.name),
    isRerunning: (run) => isAboutToRerun(repo, run),
  };
}

/** The run to take, or null. `look` answers as `chooseRun` does, or throws when it could not read GitHub. */
export async function waitForRun({ look, waitMs, log, now = Date.now, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  const deadline = now() + waitMs;
  let going = null;
  for (;;) {
    let next;
    try {
      const seen = look();
      if (seen.run) return seen.run;
      going = seen.going;
      if (!going) return null;
      next = `waiting for run ${going.id}, which is building these files (${going.status})`;
    } catch (error) {
      // A run known to be going outlives any failed look; without one, only an outage is worth waiting for.
      next = `${error instanceof Error ? error.message : String(error)}; asking again`;
      if (!going && !error?.unanswered) {
        log(next.replace(/; asking again$/, ""));
        return null;
      }
    }
    if (now() >= deadline) return null;
    log(next);
    await pause(POLL_MS);
  }
}

async function main() {
  const options = parseOptions(process.argv.slice(2), {
    repo: REPO,
    sha: OBJECT_ID,
    tree: OBJECT_ID,
    channel: CHANNEL,
    "wait-minutes": { pattern: /^\d+$/, fallback: "0" },
  });
  const { repo, sha, tree, channel } = options;
  const log = (line) => console.error(`[find-release-files] ${line}`);
  const found = await waitForRun({
    look: () => chooseRun({ ...readRunsOfFiles({ repo, sha, channel }), repo, tree, sha, log }),
    waitMs: Number(options["wait-minutes"]) * 60_000,
    log,
  });
  log(found ? `run ${found.id} built these files from ${found.head_sha}` : "no finished run built these files; this release builds its files");
  console.log(`run=${found?.id ?? ""}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${found?.id ?? ""}\n`);
}

if (import.meta.main) {
  await main();
}
