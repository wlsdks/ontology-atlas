#!/usr/bin/env node
/**
 * Brings one commit to where its release lacks nothing: every check a release reads is green and every
 * file it ships is built and attested. It starts all that is missing at once, stops
 * when one is red, and exits 0 only at the end, so what follows (landing, tag, signing) starts from
 * a finished preparation. Run it in the background, and again after any stop: what passed stands.
 *
 * The release takes the runs while the tag's Git tree is this one, and the files also when only tests
 * changed since (`../later-changes.mjs`).
 *
 *   pnpm desktop:release-prepare -- --ref=<version branch or tag> [--channel=stable|beta] [--wait-minutes=<n>] [--poll-seconds=<n>] [--repo=owner/name]
 */
import { spawnSync } from "node:child_process";

import { askForMacAgain } from "../ask-for-mac-again.mjs";
import { checksOf, startCheck } from "./release-checks.mjs";
import { CHANNEL, REPO, ghJson, parseOptions } from "./release-files.mjs";

const PREFIX = "release-prepare";
const log = (line) => console.log(`[${PREFIX}] ${line}`);
/** GitHub lists a started run within seconds. After this many looks without one, it was cancelled or never came. */
const LOOKS_FOR_A_START = 4;
/** A macOS runner asked for again comes at once or not, so the next look is soon after its minute. */
const LOOK_AFTER_ASKING_SECONDS = 65;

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

/** The release runs main's workflows and admits only a commit that holds the same. Any other commit of main may be missing here: the tag then names this one. */
function requireMainsWorkflows({ repo, ref, sha }) {
  const workflowsOf = (commit) => ghJson(["api", `repos/${repo}/contents/.github?ref=${commit}`]).find(({ name }) => name === "workflows")?.sha;
  if (workflowsOf("main") !== workflowsOf(sha)) throw new Error(`main's .github/workflows are not ${ref}'s, and its release would be refused for it. Merge origin/main into it, push, and run this again.`);
}

/** Admission refuses a commit without the newest stable release, and one may be published during the preparation. */
function requireNewestRelease({ repo, ref, sha }) {
  const { tag_name: newest } = ghJson(["api", `repos/${repo}/releases/latest`]);
  const { status } = ghJson(["api", `repos/${repo}/compare/${newest}...${sha}`]);
  if (!["ahead", "identical"].includes(status)) throw new Error(`${ref} does not contain ${newest}, the newest stable release, and its release would be refused for it. Merge origin/main into it, push, and run this again.`);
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
    if (error?.unanswered === false) throw error;
    return { ok: false, state: "unread", run: null, message: `${check.file}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

const isStartable = ({ state }) => ["absent", "partial", "expired"].includes(state);

/** Every red run at once, and what may still turn red: a push starts the checks again, so one push should repair all. */
function redText(verdicts, { repo }) {
  const red = verdicts.filter(({ verdict }) => verdict.state === "red").map(({ verdict }) => verdict);
  const unfinished = verdicts.filter(({ verdict }) => !verdict.ok && verdict.state !== "red").map(({ check, verdict }) => `${check.file} (${verdict.message})`);
  return [
    ...red.map(({ message, run }) => `${message} Its failed jobs alone, when GitHub or a runner failed: gh run rerun ${run.databaseId} --failed --repo ${repo}`),
    unfinished.length > 0 ? `Repair it now, but push only when these have ended too, so that one push repairs all: ${unfinished.join(" ")}` : "Repair it and push once.",
    "Then run this again. What passed stands.",
  ].join("\n");
}

/** Starts what is missing and waits until all of it is green; throws once one is red. */
async function finishChecks(checks, target, { waitMinutes, pollSeconds, beforeStart }) {
  const deadline = Date.now() + waitMinutes * 60_000;
  /** Each check started here, with the looks since. */
  const started = new Map();
  for (;;) {
    const verdicts = checks.map((check) => ({ check, verdict: judged(check) }));
    if (verdicts.some(({ verdict }) => verdict.state === "red")) throw new Error(redText(verdicts, target));
    const missing = verdicts.filter(({ check, verdict }) => isStartable(verdict) && !started.has(check));
    if (missing.length > 0) beforeStart();
    for (const { check } of missing) {
      startCheck(check, target);
      started.set(check, 0);
      log(`started ${check.file} on ${target.ref}`);
    }
    for (const { check, verdict } of verdicts.filter((each) => started.has(each.check) && isStartable(each.verdict))) {
      const looks = started.get(check) + 1;
      if (looks > LOOKS_FOR_A_START) throw new Error(`${check.file} was started on ${target.ref}, but no run of it counts: ${verdict.message} It was probably cancelled. Run this again to start another.`);
      started.set(check, looks);
    }
    if (verdicts.every(({ verdict }) => verdict.ok)) return;
    const waiting = verdicts.filter(({ verdict }) => !verdict.ok).map(({ check, verdict }) => (started.has(check) && isStartable(verdict) ? `${check.file} was just started` : verdict.message));
    if (Date.now() >= deadline) throw new Error(`the checks are not finished on ${target.ref}: ${waiting.join(" ")} Run this again to go on.`);
    log(`waiting: ${waiting.join(" ")}`);
    const asked = verdicts
      .filter(({ check, verdict }) => check.needsMac && verdict.state === "running" && verdict.run)
      .filter(({ verdict }) => askForMacAgain({ repo: target.repo, runId: verdict.run.databaseId, log }));
    const seconds = asked.length > 0 ? Math.min(pollSeconds, LOOK_AFTER_ASKING_SECONDS) : pollSeconds;
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}

async function main(argv) {
  const { repo, ref, channel, "wait-minutes": waitMinutes, "poll-seconds": pollSeconds } = parseOptions(argv, {
    repo: REPO,
    ref: { pattern: /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]*$/ },
    channel: CHANNEL,
    "wait-minutes": { pattern: /^\d+$/, fallback: "150" },
    "poll-seconds": { pattern: /^\d+$/, fallback: "90" },
  });
  const { sha, commit } = ghJson(["api", `repos/${repo}/commits/${encodeURIComponent(ref)}`]);
  const target = { repo, ref, sha, tree: commit?.tree?.sha, channel };
  log(`${ref} is ${sha}, tree ${target.tree}`);
  requireAdmissible(target);
  const beforeStart = () => {
    requireSameHead(target);
    requireMainsWorkflows(target);
    requireNewestRelease(target);
  };
  await finishChecks(checksOf(target), target, { waitMinutes: Number(waitMinutes), pollSeconds: Number(pollSeconds), beforeStart });
  beforeStart();
  log(`ready: ${sha}. Its release lacks nothing: land it, then tag it and dispatch the release (pnpm desktop:release does both).`);
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`[${PREFIX}] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
