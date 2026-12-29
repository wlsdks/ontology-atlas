#!/usr/bin/env node
/**
 * Finds the two finished runs whose files this release may take, one of each build (`BUILDS`): of a
 * commit in its history with nothing after it that ships, of one Git tree, and with every artifact still
 * kept. Prints `windows_linux_run=<id>` and `macos_run=<id>` and appends them to `$GITHUB_OUTPUT`. It exits 1
 * when either is missing: the release builds nothing itself, `pnpm desktop:release-prepare` does.
 *
 *   node scripts/desktop-release/release-files/find-release-files.mjs --sha=<commit> --tree=<tree> [--channel=stable|beta]
 */
import { appendFileSync } from "node:fs";

import {
  BUILDS,
  CHANNEL,
  OBJECT_ID,
  REPO,
  filesOfBuild,
  ghJson,
  isAboutToRerun,
  parseOptions,
  readLaterChanges,
  runProblems,
} from "./release-files.mjs";

/** Runs of another tree cost questions to GitHub each, and a repair follows its build within a few. */
const ASKED_RUNS = 10;

const treeOf = (run) => run?.head_commit?.tree_id;

/** Those that built the release's own tree first, then the newest others. */
function inTurn(runs, tree) {
  const newest = runs.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const isSame = (run) => treeOf(run) === tree;
  return [...newest.filter(isSame), ...newest.filter((run) => !isSame(run)).slice(0, ASKED_RUNS)];
}

/** The newest run that may supply the files of `build`, and one that still could and is going. */
export function chooseRun({ build, runs, repo, tree, sha, laterChanges, artifactsOf, isRerunning = () => false, log = () => {} }) {
  const wanted = Object.keys(filesOfBuild(build, "0.0.0"));
  let going = null;
  for (const run of inTurn(runs, tree)) {
    const isGoing = run.status !== "completed" || isRerunning(run);
    const problems = runProblems(isGoing ? { ...run, status: "completed", conclusion: "success" } : run, { repo, build });
    if (problems.length === 0 && run.head_sha !== sha) problems.push(...laterChanges(run.head_sha));
    if (isGoing) {
      if (problems.length === 0) going ??= run;
      continue;
    }
    if (problems.length === 0) {
      const kept = new Set(artifactsOf(run.id));
      const gone = wanted.filter((name) => !kept.has(name));
      if (gone.length > 0) problems.push(`it no longer keeps ${gone.join(", ")}`);
    }
    if (problems.length === 0) return { run, going: null };
    log(`run ${run.id} is not taken: ${problems.join("; ")}`);
  }
  return { run: null, going };
}

/**
 * The runs of both builds. The programs name their source tree inside and the updater compares it, so
 * both must have built one tree: the macOS app's, whose build is the dearest, or the release's own.
 *
 * @param {{ runsOf: (build: object) => object[], tree: string }} input the rest goes to `chooseRun`
 */
export function choosePair({ runsOf, tree, ...rest }) {
  const choose = (build, builtTree) =>
    chooseRun({ ...rest, tree, build, runs: runsOf(build).filter((run) => builtTree === null || treeOf(run) === builtTree) });
  const pairOf = (macos) => {
    const chosen = macos.run ?? macos.going;
    const builtTree = chosen ? treeOf(chosen) : tree;
    return { macos, windowsAndLinux: choose(BUILDS.windowsAndLinux, builtTree), builtTree };
  };
  const pair = pairOf(choose(BUILDS.macos, null));
  const isWhole = pair.windowsAndLinux.run ?? pair.windowsAndLinux.going;
  return pair.builtTree === tree || isWhole ? pair : pairOf(choose(BUILDS.macos, tree));
}

/** What `choosePair` asks GitHub: a build's manual runs, what changed up to `sha`, a run's kept artifacts, and whether one is about to start again. */
export function readBuilds({ repo, sha, channel }) {
  const listed = new Map();
  return {
    runsOf: ({ file }) => {
      if (!listed.has(file)) listed.set(file, ghJson(["api", `repos/${repo}/actions/workflows/${file}/runs?event=workflow_dispatch&per_page=100`]).workflow_runs ?? []);
      return listed.get(file);
    },
    laterChanges: (from) => readLaterChanges({ repo, from, to: sha, channel }),
    artifactsOf: (id) =>
      (ghJson(["api", `repos/${repo}/actions/runs/${id}/artifacts?per_page=100`]).artifacts ?? [])
        .filter((artifact) => !artifact.expired)
        .map((artifact) => artifact.name),
    isRerunning: (run) => isAboutToRerun(repo, run),
  };
}

function main() {
  const { repo, sha, tree, channel } = parseOptions(process.argv.slice(2), { repo: REPO, sha: OBJECT_ID, tree: OBJECT_ID, channel: CHANNEL });
  const log = (line) => console.error(`[find-release-files] ${line}`);
  const pair = choosePair({ ...readBuilds({ repo, sha, channel }), repo, tree, sha, log });
  const missing = Object.entries(BUILDS).filter(([name]) => !pair[name].run).map(([, { file }]) => file);
  if (missing.length > 0) {
    throw new Error(`no finished run of ${missing.join(" and ")} built what this release ships. Build it, then dispatch the release again: pnpm desktop:release-prepare -- --ref=<the tag> --channel=${channel}`);
  }
  const lines = [`windows_linux_run=${pair.windowsAndLinux.run.id}`, `macos_run=${pair.macos.run.id}`];
  log(`runs ${pair.windowsAndLinux.run.id} and ${pair.macos.run.id} built tree ${pair.builtTree}`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`[find-release-files] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
