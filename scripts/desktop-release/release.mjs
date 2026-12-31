#!/usr/bin/env node
/**
 * One command from the version branch to publication. It reads GitHub and Git, does the next missing step
 * (`release-steps.mjs` holds the order) and stops at the approval, which a person gives.
 */
import { spawnSync } from "node:child_process";

import { missingChangeRecord, refuseLanding } from "../lib/landing/pr-land/landing-refusals.mjs";
import { isReleaseTag, parseReleaseTag } from "../lib/release-tag.mjs";
import { askForMacAgain } from "./ask-for-mac-again.mjs";
import { downloadFactsBranch, openDownloadFacts } from "./release-run/download-facts.mjs";
import { withOwnCheckout } from "./release-run/own-checkout.mjs";
import { attempt, createRun, gitBin, pnpmBin, refuseRealProgramsUnderTest, sleep } from "./release-run/programs.mjs";
import { redWholeRuns } from "./main-whole-runs.mjs";
import { RELEASE_WORKFLOW, dispatchRelease, findReleaseRun, listDispatchedRuns, releaseRunTitle } from "./release-run/release-workflow.mjs";
import { ghBin } from "./release-status/command-runners.mjs";
import { drive, isPrepared } from "./release-steps.mjs";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
/** The environment whose reviewer publishes a draft. */
const PUBLICATION_ENVIRONMENT = "release";
/** A watched run is asked about once a minute; this many unanswered questions in a row end the watch. */
const UNANSWERED_LIMIT = 10;
const PULL_FIELDS = "number,state,title,body,headRefName,headRefOid,baseRefName,isCrossRepository,mergeable,mergeStateStatus,mergedAt,mergeCommit";

const HELP = `Usage: pnpm desktop:release -- --ref=<version branch> [--repo=${DEFAULT_REPO}]
       pnpm desktop:release -- --tag=vX.Y.Z [--repo=${DEFAULT_REPO}]

Carries a stable release from its version branch to publication. It asks GitHub and
Git how far the release is, does the next step and goes on until something stops it.
Nothing is written down between the steps: run the same command again after any
failure or interruption. --tag goes on once the tag is pushed.

  1. ask everything cheap that could refuse the release, a red whole run of main among it
  2. start the pull request's own checks (pr:ci) and prepare the branch's head
     (desktop:release-prepare)
  3. land its pull request (pr:land), when its head is still the prepared commit
  4. put vX.Y.Z of package.json on the merge when it holds the prepared files, else on
     the prepared commit, and push the tag; it is never moved
  5. ask whether the release admits the tag (desktop:release-source)
  6. start the release run and watch it
  7. stop at the approval, with exit 0: a person checks the draft and approves
  8. after publication, land the /download facts and read desktop:release-status

It never approves. It leaves your checkout's branch and files alone, except that
landing clears a merged branch's worktree. Run it in the background: it takes hours.
A beta and its promotion stay with desktop:release-run.
`;

function fail(message) {
  throw new Error(message);
}

const run = createRun(fail);
const log = (line) => console.log(`[desktop-release] ${line}`);
const io = { run, fail, log, note: (line) => console.error(`[desktop-release] ${line}`) };
const git = (args, options) => run(gitBin(), args, options);
const ghJson = (args) => run(ghBin(), args, { parseJson: true });

function parseArgs(argv) {
  const options = { repo: DEFAULT_REPO, ref: "", tag: "", intervalMs: 60_000, attempts: 30 };
  for (const arg of argv) {
    const [, name, value] = /^--(repo|ref|tag|interval-ms|attempts)=(.*)$/.exec(arg) ?? [];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") return { help: true };
    if (!name) fail(`unknown argument: ${arg}`);
    if (name === "interval-ms") options.intervalMs = Number(value);
    else options[name] = name === "attempts" ? Number(value) : value.trim();
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(options.repo)) fail("--repo must use owner/name format.");
  if (Boolean(options.ref) === Boolean(options.tag)) fail("name the release once: --ref=<version branch>, or --tag=vX.Y.Z once its tag is pushed.");
  if (options.ref && (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(options.ref) || options.ref.includes("..") || options.ref === "main")) fail(`--ref must name a version branch, got ${options.ref}.`);
  if (options.tag && !isReleaseTag(options.tag)) fail(`--tag must be vMAJOR.MINOR.PATCH, got ${options.tag}.`);
  if (options.tag && parseReleaseTag(options.tag).channel === "beta") fail(`${options.tag} is a beta: cut and promote it with pnpm desktop:release-run.`);
  for (const count of [options.intervalMs, options.attempts]) if (!Number.isInteger(count) || count < 1) fail("--interval-ms and --attempts take a positive whole number.");
  return options;
}

/** The repository's own checkout: it outlives every worktree, so the command stands there. */
function mainCheckout() {
  return /^worktree (.+)$/m.exec(git(["worktree", "list", "--porcelain"]))?.[1] ?? fail("git named no worktree of this repository.");
}

/** What origin's refs name, an annotated tag by its commit. */
function readRemoteRefs(refs) {
  const lines = git(["ls-remote", "origin", ...refs.flatMap((ref) => [ref, `${ref}^{}`])]).split("\n").filter(Boolean);
  const named = new Map(lines.map((line) => line.split("\t").toReversed()));
  return refs.map((ref) => named.get(`${ref}^{}`) ?? named.get(ref) ?? null);
}

function pullsOf(repo, head) {
  const pulls = ghJson(["pr", "list", "--repo", repo, "--head", head, "--base", "main", "--state", "all", "--limit", "20", "--json", PULL_FIELDS]);
  const own = pulls.filter((pull) => !pull.isCrossRepository).toSorted((a, b) => b.number - a.number);
  const of = (state) => own.find((pull) => pull.state === state);
  const pull = of("OPEN") ?? of("MERGED") ?? of("CLOSED") ?? null;
  return pull && { ...pull, headSha: pull.headRefOid, mergeSha: pull.mergeCommit?.oid ?? null };
}

/** The merged pull request a tagged commit came by: the one whose head it is, or that made it. */
function pullOfCommit(repo, commit) {
  const pull = ghJson(["api", `repos/${repo}/commits/${commit}/pulls`]).find((each) => each.head?.sha === commit || each.merge_commit_sha === commit);
  return pull ? { number: pull.number, state: pull.merged_at ? "MERGED" : pull.state.toUpperCase(), headSha: pull.head.sha, mergeSha: pull.merge_commit_sha } : null;
}

function readRelease(repo, tag) {
  const release = attempt(run, ghBin(), ["release", "view", tag, "--repo", repo, "--json", "isDraft"]);
  if (release.ok) return JSON.parse(release.output).isDraft ? "draft" : "published";
  return /not found|404/i.test(release.output) ? null : fail(`could not read the release ${tag}: ${release.output}`);
}

/** The id of the publication environment when the run waits for its reviewer. */
function readApproval(repo, runInfo) {
  if (!runInfo || runInfo.status === "completed") return null;
  const waiting = ghJson(["api", `repos/${repo}/actions/runs/${runInfo.databaseId}/pending_deployments`]);
  return waiting.find((each) => each.environment?.name === PUBLICATION_ENVIRONMENT)?.environment.id ?? null;
}

const treeOf = (commit) => git(["rev-parse", "--verify", `${commit}^{tree}`]);

/** The merge when it holds the prepared files, so the tag stands on main's own line; the prepared commit when main had moved on. */
function commitToTag({ headSha, mergeSha }) {
  return mergeSha && treeOf(mergeSha) === treeOf(headSha) ? mergeSha : headSha;
}

/** Everything `nextStep` asks. What a missing tag or release makes impossible is not asked. */
function readFacts({ repo, ref, tag: asked }) {
  git(["fetch", "--quiet", "--no-write-fetch-head", "origin", "main"]);
  const mainSha = git(["rev-parse", "--verify", "origin/main^{commit}"]);
  const facts = { repo, ref, tag: asked, mainSha, commit: null, branchHead: null, pull: null, tagCommit: null, release: null, run: null, environmentId: null, factsPull: null };
  if (ref) {
    [facts.branchHead] = readRemoteRefs([`refs/heads/${ref}`]);
    facts.pull = pullsOf(repo, ref);
    facts.commit = facts.pull?.state === "MERGED" ? facts.pull.headSha : facts.branchHead;
    if (!facts.commit) return facts;
    if (attempt(run, gitBin(), ["cat-file", "-e", `${facts.commit}^{commit}`]).ok === false) git(["fetch", "--quiet", "--no-write-fetch-head", "origin", facts.commit]);
    if (facts.pull?.state === "MERGED") facts.commit = commitToTag(facts.pull);
    facts.tag = `v${JSON.parse(git(["show", `${facts.commit}:package.json`])).version}`;
    if (!isReleaseTag(facts.tag)) fail(`package.json at ${facts.commit} names no release version: ${facts.tag}.`);
  }
  [facts.tagCommit] = readRemoteRefs([`refs/tags/${facts.tag}`]);
  if (!facts.tagCommit) return facts;
  if (facts.pull?.state === "MERGED" && facts.tagCommit === facts.pull.headSha) facts.commit = facts.tagCommit;
  if (!ref) {
    facts.commit = facts.tagCommit;
    facts.pull = pullOfCommit(repo, facts.commit);
  }
  facts.release = readRelease(repo, facts.tag);
  [facts.run = null] = listDispatchedRuns(io, { repo, ref: "main", workflow: RELEASE_WORKFLOW, title: releaseRunTitle(facts.tag) });
  facts.environmentId = readApproval(repo, facts.run);
  if (facts.release === "published") facts.factsPull = pullsOf(repo, downloadFactsBranch(facts.tag));
  return facts;
}

/** Runs one `pnpm` command where a person sees it work; its own words say why it refused. */
function pnpm(args, cwd) {
  log(`pnpm ${args.join(" ")}`);
  const result = spawnSync(pnpmBin(), args, { cwd, stdio: "inherit", env: process.env });
  return !result.error && result.status === 0;
}

/** The steps of `nextStep`, each on GitHub's and Git's present state. `options` holds the command line. */
function makeSteps(options) {
  const { repo, intervalMs, attempts } = options;
  const home = process.cwd();
  const own = (commit, callback) => withOwnCheckout({ run, home, commit }, callback);
  const again = ({ ref, tag }) => `pnpm desktop:release -- ${options.ref ? `--ref=${ref}` : `--tag=${tag}`}`;
  const refused = (what, facts) => ({ stop: `${what} The reason stands above. Once it is put right, go on with:\n  ${again(facts)}` });

  const holdsMainsWorkflows = ({ commit, mainSha }) => attempt(run, gitBin(), ["diff", "--quiet", commit, mainSha, "--", ".github/workflows"]).ok;

  return {
    check(facts) {
      const { pull, tag, commit } = facts;
      const files = () => {
        const listed = attempt(run, ghBin(), ["api", "--paginate", `repos/${repo}/pulls/${pull.number}/files`, "--jq", ".[].filename"]);
        return listed.ok ? listed.output.split("\n") : null;
      };
      const refusal = refuseLanding(pull) ?? missingChangeRecord(pull, files);
      if (refusal) return { stop: `#${pull.number} ${refusal}` };
      const whole = redWholeRuns({
        repo,
        gh: (args) => attempt(run, ghBin(), args),
        holds: (sha) => attempt(run, gitBin(), ["merge-base", "--is-ancestor", sha, commit]).ok,
      });
      for (const name of whole.unread) io.note(`the ${name} on main could not be read; the preparation asks for one of this release's own files`);
      if (whole.red.length > 0) return { stop: `${tag} is not prepared: a release is cut only from a main whose whole runs passed, and this one holds a red one.\n${whole.red.join("\n")}\nOnce it is green, go on with:\n  ${again(facts)}` };
      return own(commit, (cwd) => pnpm(["desktop:release-github", "--", `--repo=${repo}`, `--tag=${tag}`], cwd)) ? null : refused("GitHub or the version files are not ready for this release.", facts);
    },
    /** The pull request's own run starts beside the preparation, so the landing finds it finished. */
    prepare: (facts) =>
      (facts.pull?.state !== "OPEN" || pnpm(["pr:ci", String(facts.pull.number)], home))
      && own(facts.commit, (cwd) => pnpm(["desktop:release-prepare", "--", `--repo=${repo}`, `--ref=${facts.ref}`], cwd)) ? null : refused(`${facts.ref} is not prepared.`, facts),
    /** Main's workflows run the release, so a commit with others is stopped while its pull request can still take them. */
    land(facts) {
      if (!holdsMainsWorkflows(facts)) {
        return { stop: `main's .github/workflows changed since ${facts.commit}, and the release would refuse it. Merge origin/main into ${facts.ref}, push, then go on with:\n  ${again(facts)}` };
      }
      return pnpm(["pr:land", String(facts.pull.number)], home) ? null : refused(`#${facts.pull.number} did not land.`, facts);
    },
    /** Main's code asks of the commit what the release will ask of its tag; a prepared commit's checks are known. */
    prove(facts, done) {
      const { commit, tag, mainSha } = facts;
      if (!holdsMainsWorkflows(facts)) {
        return { stop: `main's .github/workflows changed while the pull request landed, so ${tag} on ${commit} would be refused. The version is on main and its number is free, so main's head can carry it: check out ${mainSha}, prepare it with\n  pnpm desktop:release-prepare -- --ref=main\nthen push ${tag} on it and go on with:\n  pnpm desktop:release -- --tag=${tag}${repo === DEFAULT_REPO ? "" : ` --repo=${repo}`}` };
      }
      const tree = treeOf(commit);
      const commitAndTree = [`--repo=${repo}`, `--sha=${commit}`, `--tree=${tree}`];
      const questions = [
        ["desktop:release-source", "--", "--mode=candidate", `--repo=${repo}`, `--tag=${tag}`, `--sha=${commit}`, `--main-sha=${mainSha}`],
        ["desktop:release-tag", "--", `--tag=${tag}`, `--ref=${commit}`],
      ];
      if (!isPrepared(facts, done)) {
        questions.push(
          ["exec", "node", "scripts/desktop/check-release-ci-runs.mjs", ...commitAndTree],
          ["exec", "node", "scripts/desktop-release/check-release-full-checks.mjs", ...commitAndTree],
          ["desktop:release-browser-gate", "--", ...commitAndTree],
          ["exec", "node", "scripts/desktop-release/release-files/find-release-files.mjs", ...commitAndTree],
        );
      }
      return own(mainSha, (cwd) => questions.every((question) => pnpm(question, cwd)))
        ? null
        : { stop: `${tag} is not put on ${commit}: the release would refuse it, for the reason above. When a run is still going, wait and run this again:\n  ${again(facts)}\nWhen a check is missing or red there, repair it on main and release the next version.` };
    },
    /** The push hook refuses a commit that is not the checkout's own, so the push starts at that commit. */
    tag({ commit, tag }) {
      own(commit, (cwd) => git(["push", "origin", `${commit}:refs/tags/${tag}`], { cwd }));
      log(`${tag} names ${commit}`);
    },
    admit: (facts) =>
      own(facts.mainSha, (cwd) => pnpm(["desktop:release-source", "--", "--mode=admit", `--repo=${repo}`, `--tag=${facts.tag}`, `--main-sha=${facts.mainSha}`], cwd))
        ? null
        : { stop: `The release would refuse ${facts.tag}, for the reason above. The tag stays where it is: what main gained meanwhile ships as the next version.` },
    dispatch({ tag }) {
      const target = { repo, ref: "main", tag, attempts, intervalMs: Math.min(intervalMs, 5000) };
      // A run that an interrupted command dispatched a moment ago may not be listed yet.
      sleep(target.intervalMs);
      if (listDispatchedRuns(io, { ...target, workflow: RELEASE_WORKFLOW, title: releaseRunTitle(tag) }).length > 0) return;
      const dispatchedAt = Date.now();
      dispatchRelease(io, target);
      findReleaseRun(io, target, dispatchedAt);
    },
    /** Returns once the run ended or waits for the reviewer. */
    watch({ run: watched }) {
      for (let unanswered = 0; unanswered < UNANSWERED_LIMIT;) {
        sleep(intervalMs);
        const answer = attempt(run, ghBin(), ["api", `repos/${repo}/actions/runs/${watched.databaseId}`]);
        const waiting = answer.ok && attempt(run, ghBin(), ["api", `repos/${repo}/actions/runs/${watched.databaseId}/pending_deployments`]);
        if (!waiting?.ok) {
          unanswered += 1;
          continue;
        }
        unanswered = 0;
        if (JSON.parse(answer.output).status === "completed" || JSON.parse(waiting.output).some((each) => each.environment?.name === PUBLICATION_ENVIRONMENT)) return null;
        askForMacAgain({ repo, runId: watched.databaseId, log });
      }
      return { stop: `GitHub did not answer about run ${watched.databaseId}. The release goes on there: ${watched.url}` };
    },
    openFacts(facts) {
      const { state } = openDownloadFacts(io, { repo, tag: facts.tag, home });
      if (state === "failed") return refused(`${facts.tag} is public, but /download does not name it yet.`, facts);
      return { factsCurrent: state === "current" };
    },
    landFacts: (facts) =>
      pnpm(["pr:land", String(facts.factsPull.number)], home) ? null : refused(`${facts.tag} is public, but #${facts.factsPull.number} did not land, so /download does not name it yet.`, facts),
    audit: (facts) =>
      own(facts.commit, (cwd) => pnpm(["desktop:release-status", "--", `--repo=${repo}`, `--tag=${facts.tag}`, ...(facts.pull ? [`--pr=${facts.pull.number}`] : [])], cwd))
        ? null
        : refused(`${facts.tag} is public, and the status above names what is left.`, facts),
  };
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) return console.log(HELP);
  refuseRealProgramsUnderTest(fail);
  process.chdir(mainCheckout());
  const ended = drive({ read: () => readFacts(options), steps: makeSteps(options), log });
  for (const line of ended.say.split("\n")) (ended.ok ? console.log : console.error)(line ? `[desktop-release] ${line}` : "");
  if (!ended.ok) process.exitCode = 1;
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`[desktop-release] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
