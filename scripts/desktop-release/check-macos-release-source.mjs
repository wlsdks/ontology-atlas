#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

import { RELEASE_TAG_SHAPES, isReleaseTag, parseReleaseTag } from "../lib/release-tag.mjs";
import { resolveTagCommit } from "./tag-commit.mjs";
import { ghBin } from "./release-status/command-runners.mjs";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
const FULL_SHA = /^[0-9a-f]{40}$/i;

function printHelp() {
  console.log(`Usage: pnpm desktop:release-source -- --mode=admit --tag=vX.Y.Z[-beta.N] --main-sha=COMMIT [--repo=${DEFAULT_REPO}] [--github-output]
       pnpm desktop:release-source -- --mode=candidate --tag=vX.Y.Z[-beta.N] --sha=COMMIT --main-sha=COMMIT [--repo=${DEFAULT_REPO}]
       pnpm desktop:release-source -- --mode=pin|publish --tag=vX.Y.Z[-beta.N] --sha=COMMIT [--repo=${DEFAULT_REPO}]

Peels lightweight or annotated Git tags to a commit through GitHub and fails closed.
admit runs in a clone holding --main-sha, the default-branch head the release was
dispatched from. It admits the tag's commit when that commit is on main's
first-parent history (a state main had) or is the second parent of a merge on it
(the exact head of a branch main merged), contains the newest published stable
release and is not an older version (no release goes backwards), and holds the same .github/workflows as
--main-sha (the workflow that runs is main's). --github-output appends
release_sha and release_tree to $GITHUB_OUTPUT. candidate asks the same of
--sha before its tag exists, since a pushed tag is never moved. pin rechecks later that the tag
still resolves to the admitted SHA, while main may advance. publish, run right
before a draft becomes public in a clone with full history, also rechecks that
the commit still contains the newest published stable release and is not an
older version: a promotion may have published one since admission.
`);
}

function fail(message) {
  console.error(`[desktop-release-source] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    repo: DEFAULT_REPO,
    mode: "",
    tag: (process.env.RELEASE_TAG ?? "").trim(),
    sha: "",
    mainSha: "",
    githubOutput: false,
  };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
    if (arg.startsWith("--repo=")) {
      options.repo = arg.slice("--repo=".length).trim();
      continue;
    }
    if (arg.startsWith("--mode=")) {
      options.mode = arg.slice("--mode=".length).trim();
      continue;
    }
    if (arg.startsWith("--tag=")) {
      options.tag = arg.slice("--tag=".length).trim();
      continue;
    }
    if (arg.startsWith("--sha=")) {
      options.sha = arg.slice("--sha=".length).trim();
      continue;
    }
    if (arg.startsWith("--main-sha=")) {
      options.mainSha = arg.slice("--main-sha=".length).trim();
      continue;
    }
    if (arg === "--github-output") {
      options.githubOutput = true;
      continue;
    }
    fail(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) fail("--repo must use owner/name format.");
  if (!["admit", "candidate", "pin", "publish"].includes(options.mode)) fail("--mode must be admit, candidate, pin or publish.");
  if (!isReleaseTag(options.tag)) fail(`--tag must be ${RELEASE_TAG_SHAPES}, got ${options.tag || "(empty)"}.`);
  const fromEnv = (process.env.GITHUB_SHA ?? "").trim();
  if (options.mode === "admit") {
    if (options.sha) fail("admit takes --main-sha, the dispatched default-branch head; the tag decides the release commit.");
    options.mainSha ||= fromEnv;
    if (!FULL_SHA.test(options.mainSha)) fail(`--main-sha must be a full 40-character commit SHA, got ${options.mainSha || "(empty)"}.`);
  } else if (options.mode === "candidate") {
    if (options.githubOutput) fail("candidate takes only --tag, --sha and --main-sha.");
    for (const [flag, sha] of [["--sha", options.sha], ["--main-sha", options.mainSha]]) {
      if (!FULL_SHA.test(sha)) fail(`${flag} must be a full 40-character commit SHA, got ${sha || "(empty)"}.`);
    }
  } else {
    if (options.mainSha || options.githubOutput) fail(`${options.mode} takes only --tag and --sha.`);
    options.sha ||= fromEnv;
    if (!FULL_SHA.test(options.sha)) fail(`release source sha must be a full 40-character commit SHA, got ${options.sha || "(empty)"}.`);
  }
  return options;
}

function runGh(args) {
  const result = spawnSync(ghBin(), args, { cwd: process.cwd(), encoding: "utf8" });
  if (result.error) fail(`failed to run gh ${args.join(" ")}: ${result.error.message}`);
  if (result.status !== 0) fail(`gh ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    fail(`gh ${args.join(" ")} returned invalid JSON: ${error.message}`);
  }
}

function git(args) {
  return spawnSync("git", args, { cwd: process.cwd(), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

function requireLocalCommit(sha, what) {
  if (git(["cat-file", "-e", `${sha}^{commit}`]).status !== 0) {
    fail(`${what} ${sha} is not in this clone; admission needs the default branch's full history (fetch-depth: 0).`);
  }
}

/** The newest published stable release's tag and commit, which every new release must contain. */
function latestStable(repo) {
  const tag = runGh(["api", `repos/${repo}/releases/latest`])?.tag_name;
  if (!isReleaseTag(tag ?? "")) fail(`the newest published stable release of ${repo} names no release tag (${tag ?? "none"}).`);
  return { tag, sha: resolveTagCommit({ repo, tag, readJson: runGh, fail }) };
}

/** Refuses a release that would go backwards: one lacking the newest stable release, or of an older version. */
function requireAfterStable(repo, tag, tagSha) {
  const stable = latestStable(repo);
  requireLocalCommit(stable.sha, `the newest stable release ${stable.tag}'s commit`);
  if (git(["merge-base", "--is-ancestor", stable.sha, tagSha]).status !== 0) {
    fail(`${tag} at ${tagSha} does not contain the newest stable release ${stable.tag} (${stable.sha}); a release may not go backwards.`);
  }
  const order = (version) => version.split(".").map(Number);
  const [mine, newest] = [order(parseReleaseTag(tag).version), order(parseReleaseTag(stable.tag).version)];
  const older = mine.findIndex((part, at) => part !== newest[at]);
  if (older >= 0 && mine[older] < newest[older]) {
    fail(`${tag} is an older version than the newest stable release ${stable.tag}; a release may not go backwards.`);
  }
  return stable;
}

/**
 * How main came to `sha`, or null: a commit main had, or the exact head of a branch main merged. Any
 * other commit inside a branch was no state somebody handed over, so it is refused.
 */
function standingOnMain(sha, mainSha) {
  const walked = git(["rev-list", "--first-parent", "--parents", mainSha]);
  if (walked.status !== 0) fail(`git rev-list --first-parent ${mainSha} failed: ${walked.stderr.trim()}`);
  const commits = walked.stdout.split("\n").map((line) => line.split(" "));
  if (commits.some(([commit]) => commit === sha)) return "a commit on the default branch's first-parent history";
  const merge = commits.find(([, , merged]) => merged === sha)?.[0];
  return merge ? `the head of the branch the default branch merged in ${merge}` : null;
}

function admit({ repo, tag, tagSha, mainSha, githubOutput = false, mode = "admit" }) {
  requireLocalCommit(mainSha, "the dispatched default-branch head");
  requireLocalCommit(tagSha, `${tag}'s commit`);
  const standing = standingOnMain(tagSha, mainSha);
  if (!standing) {
    fail(`${tag} names ${tagSha}, which is neither on the default branch's first-parent history at ${mainSha} nor the exact head of a branch it merged. Tag the head of the merged version branch (the second parent of its merge), or a commit the default branch had, such as its head.`);
  }
  const stable = requireAfterStable(repo, tag, tagSha);
  const workflows = git(["diff", "--quiet", tagSha, mainSha, "--", ".github/workflows"]);
  if (workflows.status !== 0) {
    fail(`${tag} at ${tagSha} holds other .github/workflows than the default-branch head ${mainSha}, whose workflow runs this release; tag a commit that holds the same ones, such as the head.`);
  }
  const tree = git(["rev-parse", "--verify", `${tagSha}^{tree}`]).stdout.trim();
  if (!FULL_SHA.test(tree)) fail(`${tagSha} has no source tree.`);
  if (githubOutput) {
    if (!process.env.GITHUB_OUTPUT) fail("--github-output needs GITHUB_OUTPUT to name a file.");
    appendFileSync(process.env.GITHUB_OUTPUT, `release_sha=${tagSha}\nrelease_tree=${tree}\n`);
  }
  const names = mode === "admit" ? "resolves to" : "may name";
  console.log(`[desktop-release-source] ${tag} ${names} ${tagSha}: ${standing}, at ${repo}'s ${mainSha}; it contains ${stable.tag} and shares the workflows${mode === "admit" ? "; admitted" : ""}`);
}

const options = parseArgs(process.argv.slice(2));
const tagSha = options.mode === "candidate" ? options.sha.toLowerCase() : resolveTagCommit({ repo: options.repo, tag: options.tag, readJson: runGh, fail });

if (options.mode === "candidate") {
  admit({ repo: options.repo, tag: options.tag, tagSha, mainSha: options.mainSha.toLowerCase(), mode: "candidate" });
} else if (options.mode === "admit") {
  admit({ repo: options.repo, tag: options.tag, tagSha, mainSha: options.mainSha.toLowerCase(), githubOutput: options.githubOutput });
} else {
  const admittedSha = options.sha.toLowerCase();
  if (tagSha !== admittedSha) {
    fail(`release tag ${options.tag} resolves to ${tagSha}, not admitted SHA ${admittedSha}; tag changed after admission.`);
  }
  if (options.mode === "publish") {
    const stable = requireAfterStable(options.repo, options.tag, admittedSha);
    console.log(`[desktop-release-source] ${options.tag} remains pinned to admitted SHA ${admittedSha} and still contains ${stable.tag}`);
  } else {
    console.log(`[desktop-release-source] ${options.tag} remains pinned to admitted SHA ${admittedSha}`);
  }
}
