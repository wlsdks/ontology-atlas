#!/usr/bin/env node
/**
 * Starts, on the version branch, everything a release of its Git tree reads: the release files
 * (`build-release-files.yml`), the full-set Checks run, the Windows and Linux checks and the whole browser
 * suite. The release takes them when its tag names the commit that merged the branch, which holds the
 * same tree while the branch already contains `main` and nothing else lands between; main may move on
 * after the merge. A run the tree already has is not started again.
 * It starts nothing until the checks that could still refuse the tag pass on this checkout, which must
 * hold the branch's tree.
 *
 *   pnpm desktop:release-prepare -- --ref=<version branch> [--repo=owner/name]
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import { chooseRun, readRunsOfFiles } from "./find-release-files.mjs";
import { FILES_WORKFLOW, REPO, ghJson, parseOptions } from "./release-files.mjs";
import { startBrowserSuite, startMissingGateRuns, startRun } from "./start-release-runs.mjs";

const PREFIX = "release-prepare";
const log = (line) => console.log(`[${PREFIX}] ${line}`);

/** What `admit-release` runs on the tag that a pushed tree can already fail. */
const ADMISSION_CHECKS = ["download:release-facts:check", "acp:registry:check"];

/** Fails now for what the release would refuse only after every run below had been paid for. */
function requireAdmissible({ ref, tree }) {
  const held = spawnSync("git", ["rev-parse", "--verify", "HEAD^{tree}"], { encoding: "utf8" }).stdout?.trim();
  if (held !== tree) {
    throw new Error(`this checkout holds tree ${(held || "nothing").slice(0, 12)}, not ${ref}'s ${tree.slice(0, 12)}. Check out ${ref} as pushed and run this again: the release's admission checks read the files here.`);
  }
  for (const check of ADMISSION_CHECKS) {
    if (spawnSync("pnpm", [check], { stdio: "inherit" }).status !== 0) {
      throw new Error(`pnpm ${check} failed, and the release refuses a tag of this tree for it. Fix it on ${ref}, push, and run this again.`);
    }
  }
}

function main(argv) {
  const { repo, ref } = parseOptions(argv, {
    repo: REPO,
    ref: { pattern: /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]*$/ },
  });
  const head = ghJson(["api", `repos/${repo}/commits/${encodeURIComponent(ref)}`]);
  const { sha } = head;
  const tree = head.commit?.tree?.sha;
  const { behind_by: behind } = ghJson(["api", `repos/${repo}/compare/main...${sha}`]);
  if (behind !== 0) {
    throw new Error(`${ref} lacks ${behind} commits of main, so main would not get its tree. Merge origin/main into it, push, and run this again.`);
  }
  log(`${ref} is ${sha}, tree ${tree}`);
  requireAdmissible({ ref, tree });
  const target = { repo, ref, sha, tree, prefix: PREFIX };
  // First in line, since the two macOS builds wait for the runners the other workflows also use.
  const { run, going } = chooseRun({ ...readRunsOfFiles({ repo, sha }), repo, tree, sha, log });
  if (run ?? going) log(`not starting ${FILES_WORKFLOW} on ${ref}: run ${(run ?? going).id} ${run ? "built" : "is building"} this tree`);
  else startRun({ ...target, file: FILES_WORKFLOW, then: "the release takes its files" });
  startMissingGateRuns(target);
  startBrowserSuite(target);
  log("land the branch, tag the commit that merged it, and dispatch the release; main may move on after that merge, and the release takes these runs while the tree is the same.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`[${PREFIX}] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
