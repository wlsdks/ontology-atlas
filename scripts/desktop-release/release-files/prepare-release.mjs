#!/usr/bin/env node
/**
 * Starts, on the version branch, everything a release of its Git tree reads: the release files
 * (`build-release-files.yml`), the full-set Checks run, the Windows and Linux checks and the whole browser
 * suite. The release takes them once `main`'s head holds the same tree, so the branch must already
 * contain `main`, and nothing else may land before it. A run the tree already has is not started again.
 *
 *   pnpm desktop:release-prepare -- --ref=<version branch> [--repo=owner/name]
 */
import { pathToFileURL } from "node:url";

import { chooseRun, readRunsOfFiles } from "./find-release-files.mjs";
import { FILES_WORKFLOW, REPO, ghJson, parseOptions } from "./release-files.mjs";
import { startBrowserSuite, startMissingGateRuns, startRun } from "./start-release-runs.mjs";

const PREFIX = "release-prepare";
const log = (line) => console.log(`[${PREFIX}] ${line}`);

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
  const target = { repo, ref, sha, tree, prefix: PREFIX };
  // First in line, since the two macOS builds wait for the runners the other workflows also use.
  const { run, going } = chooseRun({ ...readRunsOfFiles({ repo, sha }), repo, tree, sha, log });
  if (run ?? going) log(`not starting ${FILES_WORKFLOW} on ${ref}: run ${(run ?? going).id} ${run ? "built" : "is building"} this tree`);
  else startRun({ ...target, file: FILES_WORKFLOW, then: "the release takes its files" });
  startMissingGateRuns(target);
  startBrowserSuite(target);
  log("land the branch before anything else lands, tag main's head, and dispatch the release; it takes these runs while the tree is the same.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`[${PREFIX}] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
