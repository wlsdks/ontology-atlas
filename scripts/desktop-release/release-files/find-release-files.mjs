#!/usr/bin/env node
/**
 * Finds a finished run of `build-release-files.yml` whose files this release may take: same Git tree,
 * in the release's history, with every artifact still kept. Prints `run=<id>`, or `run=` when there is
 * none, and appends it to `$GITHUB_OUTPUT`; an empty answer makes the release build them itself, so
 * every doubt ends there. A run still going on the tree is waited for, and a question GitHub did not
 * answer is asked again, both up to the deadline.
 *
 *   node scripts/desktop-release/release-files/find-release-files.mjs --sha=<commit> --tree=<tree> [--wait-minutes=<n>]
 */
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  FILES_WORKFLOW,
  OBJECT_ID,
  REPO,
  expectedReleaseFiles,
  ghJson,
  historyProblems,
  parseOptions,
  readComparison,
  runProblems,
} from "./release-files.mjs";

const POLL_MS = 30_000;
/** The artifact names do not depend on the version. */
const ARTIFACTS = Object.keys(expectedReleaseFiles("0.0.0"));

/** The newest run that may supply the release, and whether one that still could is going. */
export function chooseRun({ runs, repo, tree, sha, compare, artifactsOf, log = () => {} }) {
  const ofTree = runs.filter((run) => run?.head_commit?.tree_id === tree).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  let going = null;
  for (const run of ofTree) {
    if (run.status !== "completed") {
      going ??= runProblems({ ...run, status: "completed", conclusion: "success" }, { repo, tree }).length === 0 ? run : null;
      continue;
    }
    const problems = runProblems(run, { repo, tree });
    if (problems.length === 0 && run.head_sha !== sha) problems.push(...historyProblems(compare(run.head_sha)));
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

/** What `chooseRun` asks GitHub: the workflow's manual runs, the history up to `sha`, and a run's kept artifacts. */
export function readRunsOfFiles({ repo, sha }) {
  return {
    runs: ghJson(["api", `repos/${repo}/actions/workflows/${FILES_WORKFLOW}/runs?event=workflow_dispatch&per_page=100`]).workflow_runs ?? [],
    compare: (from) => readComparison(repo, from, sha),
    artifactsOf: (id) =>
      (ghJson(["api", `repos/${repo}/actions/runs/${id}/artifacts?per_page=100`]).artifacts ?? [])
        .filter((artifact) => !artifact.expired)
        .map((artifact) => artifact.name),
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
      next = `waiting for run ${going.id}, which is building this tree (${going.status})`;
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
    "wait-minutes": { pattern: /^\d+$/, fallback: "0" },
  });
  const { repo, sha, tree } = options;
  const log = (line) => console.error(`[find-release-files] ${line}`);
  const found = await waitForRun({
    look: () => chooseRun({ ...readRunsOfFiles({ repo, sha }), repo, tree, sha, log }),
    waitMs: Number(options["wait-minutes"]) * 60_000,
    log,
  });
  log(found ? `run ${found.id} built this tree from ${found.head_sha}` : "no finished run built this tree; this release builds its files");
  console.log(`run=${found?.id ?? ""}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${found?.id ?? ""}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
