#!/usr/bin/env node
/**
 * Starts, on the version branch, everything a release of its Git tree reads: the full-set Checks run,
 * the Windows, macOS and Linux Rust checks and the whole browser suite, and once Checks and the browser
 * suite are green, the release files (`build-release-files.yml`). The files need the scarce macOS
 * runner for longest, and those two refuse most trees while the Rust run is still going, so a tree
 * they refuse builds no app. It waits for them up to `--wait-minutes`; run it in the background.
 *
 * The release takes the files while its commit differs from the built one only in tests
 * (`../later-changes.mjs`), and the runs while the tag's tree is the branch's; main may move on after
 * the merge. A run that counts already is not started again.
 * It starts nothing until the checks that could still refuse the tag pass on this checkout, which must
 * hold the branch's tree.
 *
 *   pnpm desktop:release-prepare -- --ref=<version branch> [--channel=stable|beta] [--wait-minutes=<n>] [--repo=owner/name]
 */
import { spawnSync } from "node:child_process";

import { chooseRun, readRunsOfFiles } from "./find-release-files.mjs";
import { CHANNEL, FILES_WORKFLOW, REPO, ghJson, parseOptions } from "./release-files.mjs";
import { readUntilSettled } from "../release-run-gate.mjs";
import { readEarlyVerdicts, startBrowserSuite, startMissingGateRuns, startRun } from "./start-release-runs.mjs";

const PREFIX = "release-prepare";
const log = (line) => console.log(`[${PREFIX}] ${line}`);

/** What `admit-release` runs on the tag that a pushed tree can already fail. */
const ADMISSION_CHECKS = ["download:release-facts:check"];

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

/** Throws unless Checks and the browser suite end green in time: a tree they refuse builds no app. */
async function requireEarlyVerdicts(target, waitMinutes) {
  const entries = await readUntilSettled({ read: () => readEarlyVerdicts(target), waitMinutes, prefix: PREFIX });
  const refused = entries.filter(({ verdict }) => !verdict.ok);
  if (refused.length === 0) return;
  throw new Error(`${FILES_WORKFLOW} is not started on ${target.ref}: ${refused.map(({ verdict }) => verdict.message).join(" ")} Run this again once both are green; what passed is not run again.`);
}

async function main(argv) {
  const { repo, ref, channel, "wait-minutes": waitMinutes } = parseOptions(argv, {
    repo: REPO,
    ref: { pattern: /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]*$/ },
    channel: CHANNEL,
    "wait-minutes": { pattern: /^\d+$/, fallback: "60" },
  });
  const readHead = () => ghJson(["api", `repos/${repo}/commits/${encodeURIComponent(ref)}`]);
  const head = readHead();
  const { sha } = head;
  const tree = head.commit?.tree?.sha;
  const { behind_by: behind } = ghJson(["api", `repos/${repo}/compare/main...${sha}`]);
  if (behind !== 0) {
    throw new Error(`${ref} lacks ${behind} commits of main, so main would not get its tree. Merge origin/main into it, push, and run this again.`);
  }
  log(`${ref} is ${sha}, tree ${tree}`);
  requireAdmissible({ ref, tree });
  const target = { repo, ref, sha, tree, prefix: PREFIX };
  const { run, going } = chooseRun({ ...readRunsOfFiles({ repo, sha, channel }), repo, tree, sha, log });
  startMissingGateRuns(target);
  startBrowserSuite(target);
  if (run ?? going) {
    log(`not starting ${FILES_WORKFLOW} on ${ref}: run ${(run ?? going).id} ${run ? "built" : "is building"} what this branch ships`);
  } else {
    await requireEarlyVerdicts(target, Number(waitMinutes));
    const { sha: newest } = readHead();
    if (newest !== sha) throw new Error(`${ref} moved to ${newest} while its checks ran on ${sha}, and nothing checked the newer commit. Run this again.`);
    if (!startRun({ ...target, file: FILES_WORKFLOW, then: "the release takes its files" })) throw new Error("the release has no files yet.");
  }
  log("land the branch, tag the commit that merged it, and dispatch the release; main may move on after that merge, and the release takes these runs while the tree is the same.");
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`[${PREFIX}] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
