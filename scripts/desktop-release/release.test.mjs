import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

import "../lib/test-git/own-git-config.mjs";
import { RELEASE_FACTS_FILES } from "../download/release-facts-files.mjs";

const SCRIPT = resolve("scripts/desktop-release/release.mjs");
const REF = "chore/v1.2.3";
const TAG = "v1.2.3";
const FACTS_BRANCH = `chore/download-facts-${TAG}`;

/** What both stand-ins share: the state file, the log of calls and Git on the bare repository that stands for GitHub. */
const PRELUDE = `#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const root = process.env.FAKE_ROOT;
const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(root + "/state.json", "utf8"));
const save = () => writeFileSync(root + "/state.json", JSON.stringify(state));
const note = (name) => appendFileSync(root + "/calls.log", name + " " + args.join(" ") + "\\n");
const origin = (...rest) => execFileSync("git", rest, { cwd: root + "/origin.git", encoding: "utf8" }).trim();
const head = (branch) => { try { return origin("rev-parse", "--verify", "--quiet", "refs/heads/" + branch); } catch { return null; } };
`;

const GH = `${PRELUDE}
note("gh");
const out = (value) => process.stdout.write(typeof value === "string" ? value : JSON.stringify(value));
const line = args.join(" ");
if (line.startsWith("pr list")) {
  const branch = args[args.indexOf("--head") + 1];
  out(state.pulls.filter((pull) => pull.headRefName === branch).map((pull) => ({ ...pull, headRefOid: pull.state === "OPEN" ? head(branch) : pull.headRefOid, mergeCommit: pull.mergeCommit ? { oid: pull.mergeCommit } : null })));
} else if (line.startsWith("pr create")) {
  const branch = args[args.indexOf("--head") + 1];
  state.pulls.push({ number: 10, state: "OPEN", title: "chore: facts", headRefName: branch, baseRefName: "main", isCrossRepository: false });
  save();
  out("https://github.test/pull/10");
} else if (/\\/commits\\/\\w+\\/pulls$/.test(line)) {
  out(state.pulls.filter((pull) => pull.state === "MERGED").map((pull) => ({ number: pull.number, state: "closed", merged_at: "2026-01-01", merge_commit_sha: pull.mergeCommit, head: { sha: pull.headRefOid } })));
} else if (/\\/pulls\\/\\d+\\/files/.test(line)) {
  out("package.json");
} else if (line.startsWith("release view")) {
  if (!state.release) { process.stderr.write("release not found"); process.exit(1); }
  out({ isDraft: state.release === "draft" });
} else if (line.startsWith("run list")) {
  out(state.runs);
} else if (line.startsWith("workflow run release-macos.yml")) {
  state.runs.push({ databaseId: 7, displayTitle: "Release Desktop " + args.at(-1).slice(4), headBranch: "main", event: "workflow_dispatch", status: "in_progress", conclusion: null, createdAt: new Date().toISOString(), url: "https://github.test/run/7" });
  save();
  if (state.dieAfterDispatch) { delete state.dieAfterDispatch; save(); process.exit(1); }
} else if (/actions\\/runs\\/7$/.test(line)) {
  if (state.macWaits) {
    // Asked for the first time, then cancelled, then under way again.
    out({ ...state.runs[0], run_attempt: 1, ...(state.macWaits === "cancelled" ? { status: "completed", conclusion: "cancelled" } : {}) });
    process.exit(0);
  }
  if (state.runs[0].status === "in_progress") { state.runs[0].status = "waiting"; state.release = "draft"; save(); }
  out(state.runs[0]);
} else if (/actions\\/runs\\/7\\/jobs\\?/.test(line)) {
  out({ jobs: [{ name: "Sign", status: "queued", labels: ["macos-15"], runner_name: "", created_at: "2026-01-01T00:00:00Z" }] });
} else if (line.startsWith("run cancel 7 ")) {
  state.macWaits = "cancelled";
  save();
} else if (line.startsWith("run rerun 7 --failed ")) {
  state.macWaits = null;
  save();
} else if (/actions\\/runs\\/7\\/pending_deployments$/.test(line)) {
  out(state.runs[0].status === "waiting" ? [{ environment: { id: 77, name: "release" } }] : []);
} else {
  process.stderr.write("unexpected gh call: " + line);
  process.exit(2);
}
`;

const PNPM = `${PRELUDE}
import { existsSync } from "node:fs";
import { join } from "node:path";
note("pnpm");
appendFileSync(root + "/places.log", args[0] + " " + process.cwd() + "\\n");
if (state.refuses === (args[0] === "exec" ? args[2] : args[0])) process.exit(1);
if (args[0] === "desktop:release-prepare" && state.moveHeadWhile === "prepare") {
  delete state.moveHeadWhile;
  save();
  const tip = head("${REF}");
  origin("update-ref", "refs/heads/${REF}", origin("commit-tree", tip + "^{tree}", "-p", tip, "-m", "fix: one more"));
}
if (args[0] === "pr:land") {
  const pull = state.pulls.find(({ number }) => String(number) === args[1]);
  if (state.moveHeadWhile === "land") {
    delete state.moveHeadWhile;
    const tip = head(pull.headRefName);
    origin("update-ref", "refs/heads/" + pull.headRefName, origin("commit-tree", tip + "^{tree}", "-p", tip, "-m", "fix: pushed meanwhile"));
  }
  const merged = head(pull.headRefName);
  // Another branch landed during the preparation: the merge holds other files than the prepared head.
  const files = state.workflowsMoved ? state.workflowsMoved : state.mainMoved ? "main^{tree}" : merged + "^{tree}";
  pull.mergeCommit = origin("commit-tree", files, "-p", head("main"), "-p", merged, "-m", "merge");
  origin("update-ref", "refs/heads/main", pull.mergeCommit);
  origin("update-ref", "-d", "refs/heads/" + pull.headRefName);
  Object.assign(pull, { state: "MERGED", headRefOid: merged });
  // The landing clears the merged branch's own worktree.
  if (existsSync(root + "/slice")) execFileSync("git", ["worktree", "remove", root + "/slice"]);
  save();
}
if (args[0] === "download:release-facts") for (const file of ${JSON.stringify(RELEASE_FACTS_FILES)}) writeFileSync(join(process.cwd(), file), "facts of ${TAG}\\n");
`;

/** Real Git, so that checkouts, the tag and the pushes are the real ones; each call is noted. */
const GIT = `#!/bin/sh
echo "git $*" >> "$FAKE_ROOT/calls.log"
exec git "$@"
`;

/** A person's clone on the version branch, beside the bare repository it pushes to, with GitHub's state in a file. */
function withRelease(run) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "omo-release-command-")));
  try {
    const home = join(root, "home");
    const git = (...args) => execFileSync("git", args, { cwd: home, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    const write = (file, text) => {
      mkdirSync(dirname(join(home, file)), { recursive: true });
      writeFileSync(join(home, file), text);
    };
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "origin.git")]);
    mkdirSync(home);
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Release");
    git("config", "user.email", "release@example.com");
    git("remote", "add", "origin", join(root, "origin.git"));
    for (const file of RELEASE_FACTS_FILES) write(file, "facts of v1.2.2\n");
    write("package.json", '{ "version": "1.2.2" }\n');
    git("add", ".");
    git("commit", "-q", "-m", "chore: base");
    git("switch", "-q", "-c", REF);
    write("package.json", '{ "version": "1.2.3" }\n');
    git("commit", "-q", "-am", "chore: v1.2.3");
    git("push", "-q", "origin", "main", REF);
    for (const [name, text] of [["gh", GH], ["pnpm", PNPM], ["git", GIT]]) {
      writeFileSync(join(root, `${name}.mjs`), text);
      chmodSync(join(root, `${name}.mjs`), 0o755);
    }
    const readState = () => JSON.parse(readFileSync(join(root, "state.json"), "utf8"));
    const setState = (change) => writeFileSync(join(root, "state.json"), JSON.stringify({ ...readState(), ...change }));
    writeFileSync(join(root, "state.json"), JSON.stringify({ pulls: [{ number: 9, state: "OPEN", title: "chore: v1.2.3", headRefName: REF, baseRefName: "main", isCrossRepository: false }], runs: [], release: null }));
    const all = [];
    const linesOf = (name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8").trim().split("\n") : []);
    const release = (args = [`--ref=${REF}`], { cwd = home } = {}) => {
      rmSync(join(root, "calls.log"), { force: true });
      const result = spawnSync(process.execPath, [SCRIPT, ...args, "--interval-ms=1", "--attempts=3"], {
        cwd, encoding: "utf8",
        env: { ...process.env, FAKE_ROOT: root, OATLAS_GH_BIN: join(root, "gh.mjs"), OATLAS_GIT_BIN: join(root, "git.mjs"), OATLAS_PNPM_BIN: join(root, "pnpm.mjs") },
      });
      const calls = linesOf("calls.log");
      all.push(...calls);
      return { ...result, calls, steps: stepsOf(calls) };
    };
    /** What the reviewer's approval makes of the run. */
    const publish = () => setState({ release: "published", runs: readState().runs.map((each) => ({ ...each, status: "completed", conclusion: "success" })) });
    /** The landing and the tag of an earlier start, with the release run it dispatched, if any. */
    const alreadyTagged = (run, release = null) => {
      const head = git("rev-parse", REF);
      const merge = git("commit-tree", `${head}^{tree}`, "-p", git("rev-parse", "main"), "-p", head, "-m", "merge");
      git("push", "-q", "origin", `${head}:refs/tags/${TAG}`, `${merge}:refs/heads/main`, `:refs/heads/${REF}`);
      const [pull] = readState().pulls;
      const runs = run ? [{ databaseId: 7, displayTitle: `Release Desktop ${TAG}`, headBranch: "main", event: "workflow_dispatch", createdAt: "2026-01-01T00:00:00Z", url: "https://github.test/run/7", ...run }] : [];
      setState({ release, runs, pulls: [{ ...pull, state: "MERGED", headRefOid: head, mergeCommit: merge }] });
      return head;
    };
    const onOrigin = (ref) => spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: join(root, "origin.git"), encoding: "utf8" }).stdout.trim();
    run({ git, home, root, release, publish, setState, alreadyTagged, onOrigin, places: () => linesOf("places.log") });
    refuseUnsafe(all);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Nothing the command ran may force a push, move or delete a tag, or approve. */
function refuseUnsafe(calls) {
  assert.ok(calls.length > 0, "no call was noted");
  for (const call of calls) {
    assert.doesNotMatch(call, /^git (?:.* )?push .*(?:-f\b|--force|--delete|\+\S*:| :\S)/, call);
    assert.doesNotMatch(call, /^git (?:.* )?tag\b/, call);
    assert.doesNotMatch(call, /state=approved|-X POST|--method/, call);
    assert.doesNotMatch(call, /^git (?:checkout|switch|reset|stash)\b/, call);
  }
}

test("the guard on unsafe calls refuses each of them", () => {
  const unsafe = ["git push --force origin x:refs/tags/v1", "git push -f origin x", "git push origin +x:refs/tags/v1", "git push origin :refs/tags/v1", "git push origin --delete v1", "git tag -d v1", "gh api -X POST repos/o/r", "gh api x -f state=approved", "git checkout -B x"];
  for (const call of unsafe) assert.throws(() => refuseUnsafe([call]), assert.AssertionError, call);
});

/** The calls that change something or start one of the release's own commands. */
function stepsOf(calls) {
  return calls.flatMap((call) => {
    if (call.startsWith("pnpm ")) return [call.split(" ")[1] === "exec" ? call.split(" ")[3] : call.split(" ").slice(1, 2).concat(call.startsWith("pnpm pr:land") ? call.split(" ")[2] : []).join(" ")];
    if (call.startsWith("git push")) return [`push ${call.split(":").at(-1)}`];
    if (/^gh (?:workflow run|pr create)/.test(call)) return [call.split(" ").slice(1, 3).join(" ")];
    return [];
  });
}

const TO_APPROVAL = [
  "desktop:release-github", "pr:ci", "desktop:release-prepare", "pr:land 9", "desktop:release-source", "desktop:release-tag",
  `push refs/tags/${TAG}`, "desktop:release-source", "workflow run",
];
const TO_END = ["download:release-facts", "install", `push refs/heads/${FACTS_BRANCH}`, "pr create", "pr:land 10", "desktop:release-status"];

test("one command goes from the branch to the approval, and after it to the end", () => {
  withRelease(({ git, home, release, publish, onOrigin, places }) => {
    const prepared = git("rev-parse", REF);
    const first = release();
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(first.steps, TO_APPROVAL);
    assert.equal(onOrigin(`refs/tags/${TAG}`), onOrigin("refs/heads/main"), "the merge holds the prepared files, so the tag stands on main's own line");
    assert.equal(onOrigin("refs/heads/main^2"), prepared);
    assert.match(first.stdout, /waits for a person/);
    assert.match(first.stdout, /environment_ids\[\]=77/);

    // A second start while it waits does nothing, and says the same.
    const again = release([`--tag=${TAG}`]);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(again.steps, []);
    assert.match(again.stdout, /waits for a person/);

    publish();
    const last = release([`--tag=${TAG}`]);
    assert.equal(last.status, 0, last.stderr);
    assert.deepEqual(last.steps, TO_END);
    assert.match(last.stdout, /is released, and \/download names it/);
    assert.equal(onOrigin(`refs/heads/${FACTS_BRANCH}`), "");
    assert.ok(last.calls.some((call) => call.includes("desktop:release-status -- --repo=wlsdks/ontology-atlas --tag=v1.2.3 --pr=9")), last.calls.join("\n"));

    const over = release();
    assert.equal(over.status, 0, over.stderr);
    assert.deepEqual(over.steps, ["desktop:release-status"], "a finished release starts nothing");

    // The person's checkout kept its branch and its files; every checkout of the command's own is gone.
    assert.equal(git("symbolic-ref", "--short", "HEAD"), REF);
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(git("worktree", "list").split("\n").length, 1);
    for (const place of places()) {
      const [command, folder] = place.split(" ");
      if (command.startsWith("pr:")) assert.equal(folder, home);
      else assert.notEqual(folder, home, `${command} ran in the person's checkout`);
    }
  });
});

test("a red whole run of main stops the command before anything is prepared, while the branch holds its commit", () => {
  withRelease(({ git, home, release, setState }) => {
    const redOn = (headSha) => setState({ runs: [{ databaseId: 5, displayTitle: "Browser suite: whole run", headBranch: "main", headSha, event: "workflow_dispatch", status: "completed", conclusion: "failure", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:20:00Z", url: "https://github.test/run/5" }] });
    redOn(git("rev-parse", "main"));
    const result = release();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /v1\.2\.3 is not prepared: a release is cut only from a main whose whole runs passed[\s\S]*github\.test\/run\/5[\s\S]*gh workflow run e2e\.yml/);
    assert.deepEqual(result.steps, []);

    // Main went red on a merge this release does not hold.
    git("switch", "-q", "main");
    writeFileSync(join(home, "later.txt"), "later\n");
    git("add", ".");
    git("commit", "-q", "-m", "feat: later");
    redOn(git("rev-parse", "HEAD"));
    git("switch", "-q", REF);
    setState({ refuses: "desktop:release-github" });
    assert.deepEqual(release().steps, ["desktop:release-github"], "the red run is not in the way of the next question");
  });
});

test("workflows that changed on main stop the command while the pull request can still take them", () => {
  withRelease(({ git, home, release, onOrigin }) => {
    git("switch", "-q", "main");
    mkdirSync(join(home, ".github/workflows"), { recursive: true });
    writeFileSync(join(home, ".github/workflows/release-macos.yml"), "name: other\n");
    git("add", ".");
    git("commit", "-q", "-m", "ci: other");
    git("push", "-q", "origin", "main");
    git("switch", "-q", REF);
    const result = release();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /main's \.github\/workflows changed[\s\S]*Merge origin\/main/);
    assert.deepEqual(result.steps, ["desktop:release-github", "pr:ci", "desktop:release-prepare"]);
    assert.equal(onOrigin(`refs/tags/${TAG}`), "");
  });
});

test("workflows that changed during the landing leave no tag, and the command names main's head as the way on", () => {
  withRelease(({ git, home, release, setState, onOrigin }) => {
    git("switch", "-q", "-c", "other");
    mkdirSync(join(home, ".github/workflows"), { recursive: true });
    writeFileSync(join(home, ".github/workflows/release-macos.yml"), "name: other\n");
    git("add", ".");
    git("commit", "-q", "-m", "ci: other");
    git("push", "-q", "origin", "other");
    setState({ workflowsMoved: git("rev-parse", "other^{tree}") });
    git("switch", "-q", REF);
    const result = release();
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`changed while the pull request landed[\\s\\S]*check out ${onOrigin("refs/heads/main")}[\\s\\S]*--ref=main[\\s\\S]*--tag=${TAG}`));
    assert.deepEqual(result.steps, ["desktop:release-github", "pr:ci", "desktop:release-prepare", "pr:land 9"]);
    assert.equal(onOrigin(`refs/tags/${TAG}`), "");
  });
});

test("a merge that holds more than the prepared files leaves the tag to the prepared commit", () => {
  withRelease(({ git, release, setState, onOrigin }) => {
    const prepared = git("rev-parse", REF);
    setState({ mainMoved: true });
    const result = release();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.steps, TO_APPROVAL);
    assert.equal(onOrigin(`refs/tags/${TAG}`), prepared);
    assert.deepEqual(release([`--ref=${REF}`]).steps, [], "a second start knows the tag it put there");
  });
});

test("a start from a worktree the landing clears goes on from the repository's own checkout", () => {
  withRelease(({ git, root, release }) => {
    git("switch", "-q", "main");
    git("worktree", "add", "-q", join(root, "slice"), REF);
    const result = release([`--ref=${REF}`], { cwd: join(root, "slice") });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(root, "slice")), false);
    assert.deepEqual(result.steps, TO_APPROVAL);
  });
});

test("a refused preparation lands nothing, and the next start goes on from it", () => {
  withRelease(({ release, setState }) => {
    setState({ refuses: "desktop:release-prepare" });
    const refused = release();
    assert.equal(refused.status, 1);
    assert.deepEqual(refused.steps, ["desktop:release-github", "pr:ci", "desktop:release-prepare"]);
    assert.match(refused.stderr, /is not prepared[\s\S]*pnpm desktop:release -- --ref=chore\/v1\.2\.3/);
    setState({ refuses: null });
    assert.deepEqual(release().steps, TO_APPROVAL);
  });
});

test("a branch that moves while it is prepared is prepared again before it lands", () => {
  withRelease(({ git, release, setState, onOrigin }) => {
    const old = git("rev-parse", REF);
    setState({ moveHeadWhile: "prepare" });
    const result = release();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.steps, ["desktop:release-github", "pr:ci", "desktop:release-prepare", ...TO_APPROVAL]);
    assert.match(result.stdout, /moved from the prepared/);
    assert.notEqual(onOrigin(`refs/tags/${TAG}`), old);
    assert.equal(onOrigin(`refs/tags/${TAG}^2`), onOrigin("refs/heads/main^2"));
    assert.notEqual(onOrigin("refs/heads/main^2"), old);
  });
});

const GATES = ["scripts/desktop/check-release-ci-runs.mjs", "scripts/desktop-release/check-release-full-checks.mjs", "desktop:release-browser-gate", "scripts/desktop-release/release-files/find-release-files.mjs"];

test("a head pushed during the landing gets a tag only when its own checks are green", () => {
  withRelease(({ release, setState, onOrigin }) => {
    setState({ moveHeadWhile: "land", refuses: GATES[0] });
    const result = release();
    assert.equal(result.status, 1);
    assert.deepEqual(result.steps.slice(-3), ["desktop:release-source", "desktop:release-tag", GATES[0]]);
    assert.equal(onOrigin(`refs/tags/${TAG}`), "");
    assert.match(result.stderr, /is not put on/);
  });
});

test("a command stopped after the landing asks for the commit's own checks, then goes on", () => {
  withRelease(({ release, setState }) => {
    setState({ refuses: "desktop:release-tag" });
    assert.equal(release().status, 1);
    setState({ refuses: null });
    const next = release();
    assert.equal(next.status, 0, next.stderr);
    assert.deepEqual(next.steps, ["desktop:release-source", "desktop:release-tag", ...GATES, `push refs/tags/${TAG}`, "desktop:release-source", "desktop:release-prepare", "workflow run"]);
  });
});

test("a command stopped after the tag was pushed goes on with the admission", () => {
  withRelease(({ release, alreadyTagged, onOrigin }) => {
    const prepared = alreadyTagged();
    const result = release([`--tag=${TAG}`]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.steps, ["desktop:release-source", "desktop:release-prepare", "workflow run"]);
    assert.ok(result.calls.some((call) => call.includes(`desktop:release-prepare -- --repo=wlsdks/ontology-atlas --ref=${TAG}`)));
    assert.equal(onOrigin(`refs/tags/${TAG}`), prepared);
  });
});

test("a command stopped right after the dispatch watches that run and starts no second one", () => {
  withRelease(({ release, setState, alreadyTagged }) => {
    alreadyTagged();
    setState({ dieAfterDispatch: true });
    assert.equal(release().status, 1);
    const next = release([`--tag=${TAG}`]);
    assert.equal(next.status, 0, next.stderr);
    assert.deepEqual(next.steps, []);
    assert.match(next.stdout, /waits for a person/);
  });
});

test("signing that got no macOS runner is asked for again while the run is watched", () => {
  withRelease(({ release, setState, alreadyTagged }) => {
    alreadyTagged({ status: "in_progress", conclusion: null });
    setState({ macWaits: "queued" });
    const result = release([`--tag=${TAG}`]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls.filter((call) => /^gh run (?:cancel|rerun)/.test(call)), ["gh run cancel 7 --repo wlsdks/ontology-atlas", "gh run rerun 7 --failed --repo wlsdks/ontology-atlas"]);
    assert.match(result.stdout, /asked for again[\s\S]*waits for a person/);
  });
});

test("a red release run is named, and no second one is started over it", () => {
  withRelease(({ release, alreadyTagged }) => {
    alreadyTagged({ status: "completed", conclusion: "failure" });
    const result = release([`--tag=${TAG}`]);
    assert.equal(result.status, 1);
    assert.deepEqual(result.steps, []);
    assert.match(result.stderr, /gh run rerun 7 --repo wlsdks\/ontology-atlas --failed/);
  });
});

test("a tag that names another commit stops the command before anything is prepared, and stays", () => {
  withRelease(({ git, release, onOrigin }) => {
    const base = git("rev-parse", "main");
    git("push", "-q", "origin", `${base}:refs/tags/${TAG}`);
    const result = release();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /A pushed tag is never moved or deleted/);
    assert.deepEqual(result.steps, []);
    assert.equal(onOrigin(`refs/tags/${TAG}`), base);
  });
});

test("facts an interrupted start already pushed are opened as they are", () => {
  withRelease(({ git, release, alreadyTagged }) => {
    alreadyTagged({ status: "completed", conclusion: "success" }, "published");
    git("push", "-q", "origin", `${REF}:refs/heads/${FACTS_BRANCH}`);
    const result = release([`--tag=${TAG}`]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.steps, ["pr create", "pr:land 10", "desktop:release-status"]);
  });
});

test("a test that hands in no stand-in reaches no real program, and a malformed request starts nothing", () => {
  const ask = (args, env = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...process.env, OATLAS_GH_BIN: "", OATLAS_GIT_BIN: "", OATLAS_PNPM_BIN: "", ...env } });
  assert.match(ask([`--ref=${REF}`]).stderr, /would reach the real repository: OATLAS_GH_BIN and OATLAS_GIT_BIN and OATLAS_PNPM_BIN not set/);
  assert.match(ask([`--ref=${REF}`], { OATLAS_GH_BIN: "false", NODE_TEST_CONTEXT: undefined }).stderr, /OATLAS_GIT_BIN and OATLAS_PNPM_BIN not set/);
  for (const [args, reason] of [
    [[], /name the release once/],
    [[`--ref=${REF}`, `--tag=${TAG}`], /name the release once/],
    [["--ref=main"], /--ref must name a version branch/],
    [["--tag=v1.2.3-beta.1"], /is a beta: cut and promote it with pnpm desktop:release-run/],
    [["--approve"], /unknown argument: --approve/],
  ]) {
    const result = ask(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, reason);
  }
});
