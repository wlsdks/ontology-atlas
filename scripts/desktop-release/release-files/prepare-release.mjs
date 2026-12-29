#!/usr/bin/env node
/**
 * Brings one commit to where its release lacks nothing: every check a release reads is green and every
 * file it ships is built and attested. It starts only what is missing, in the order of `stagesOf`, stops
 * at the first red one, and exits 0 only at the end, so what follows (landing, tag, signing) starts from
 * a finished preparation. Run it in the background, and again after any stop: what passed stands.
 *
 * The release takes the runs while the tag's Git tree is this one, and the files also when only tests
 * changed since (`../later-changes.mjs`).
 *
 *   pnpm desktop:release-prepare -- --ref=<version branch or tag> [--channel=stable|beta] [--wait-minutes=<n> for each stage] [--repo=owner/name]
 */
import { spawnSync } from "node:child_process";

import { startCheck, stagesOf } from "./release-checks.mjs";
import { CHANNEL, REPO, ghJson, parseOptions } from "./release-files.mjs";

const PREFIX = "release-prepare";
const log = (line) => console.log(`[${PREFIX}] ${line}`);
const POLL_MS = 90_000;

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

/** A branch that lacks commits of main would be landed with a tree nothing here checked. A landed commit lacks only what came after it. */
function requireCurrent({ repo, ref, sha }) {
  const { behind_by: behind, ahead_by: ahead } = ghJson(["api", `repos/${repo}/compare/main...${sha}`]);
  if (behind > 0 && ahead > 0) throw new Error(`${ref} lacks ${behind} commits of main. Merge origin/main into it, push, and run this again.`);
}

function requireSameHead({ repo, ref, sha }) {
  const { sha: newest } = ghJson(["api", `repos/${repo}/commits/${encodeURIComponent(ref)}`]);
  if (newest !== sha) throw new Error(`${ref} moved to ${newest} while ${sha} was prepared. Run this again for the newer commit.`);
}

/** What GitHub says of a check, or that it did not say: one unanswered question is no verdict. */
function judged(check) {
  try {
    return check.judge();
  } catch (error) {
    return { ok: false, state: "unread", run: null, message: `${check.file}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

const isStartable = ({ state }) => ["absent", "partial", "expired"].includes(state);

/** Starts what a stage lacks and waits until all of it is green; throws at the first red. */
async function finishStage({ name, checks }, target, waitMinutes, beforeStart) {
  const deadline = Date.now() + waitMinutes * 60_000;
  const started = new Set();
  for (;;) {
    const verdicts = checks.map((check) => ({ check, verdict: judged(check) }));
    const red = verdicts.find(({ verdict }) => verdict.state === "red");
    if (red) {
      throw new Error(`${red.verdict.message} Repair it and push, or rerun its failed jobs (gh run rerun ${red.verdict.run.databaseId} --failed --repo ${target.repo}); then run this again. What passed stands.`);
    }
    const missing = verdicts.filter(({ check, verdict }) => isStartable(verdict) && !started.has(check));
    if (missing.length > 0) beforeStart();
    for (const { check } of missing) {
      startCheck(check, target);
      started.add(check);
      log(`started ${check.file} on ${target.ref}`);
    }
    if (verdicts.every(({ verdict }) => verdict.ok)) return log(`${name}: all green on ${target.sha}`);
    const waiting = verdicts.filter(({ verdict }) => !verdict.ok).map(({ check, verdict }) => (started.has(check) && isStartable(verdict) ? `${check.file} was just started` : verdict.message));
    if (Date.now() >= deadline) throw new Error(`${name} is not finished on ${target.ref}: ${waiting.join(" ")} Run this again to go on.`);
    log(`waiting: ${waiting.join(" ")}`);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

async function main(argv) {
  const { repo, ref, channel, "wait-minutes": waitMinutes } = parseOptions(argv, {
    repo: REPO,
    ref: { pattern: /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]*$/ },
    channel: CHANNEL,
    "wait-minutes": { pattern: /^\d+$/, fallback: "150" },
  });
  const { sha, commit } = ghJson(["api", `repos/${repo}/commits/${encodeURIComponent(ref)}`]);
  const target = { repo, ref, sha, tree: commit?.tree?.sha, channel };
  log(`${ref} is ${sha}, tree ${target.tree}`);
  requireAdmissible(target);
  const beforeStart = () => {
    requireSameHead(target);
    requireCurrent(target);
  };
  for (const stage of stagesOf(target)) await finishStage(stage, target, Number(waitMinutes), beforeStart);
  requireSameHead(target);
  log(`ready: ${sha}. Its release lacks nothing: land it, tag this very commit and dispatch the release.`);
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`[${PREFIX}] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
