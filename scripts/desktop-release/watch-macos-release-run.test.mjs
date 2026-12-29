import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

import { RELEASE_FACTS_FILES } from "../download/release-facts-files.mjs";

const admittedSha = "a".repeat(40);

function writeFakeGh(root, scenario) {
  const binPath = join(root, "fake-gh.mjs");
  const statePath = join(root, "state.json");
  writeFileSync(statePath, JSON.stringify({ dispatched: false, runListCalls: 0, calls: [] }));
  writeFileSync(
    binPath,
    `#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
const scenario = ${JSON.stringify(scenario)};
const statePath = ${JSON.stringify(statePath)};
const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(statePath, "utf8"));
function save() { writeFileSync(statePath, JSON.stringify(state)); }
function out(value) { process.stdout.write(typeof value === "string" ? value : JSON.stringify(value)); }
function err(value) { process.stderr.write(value); }
const tag = scenario.tag ?? "v0.1.0";
state.calls.push(args.join(" "));
save();
if (args[0] === "pr" && args[1] === "create" && args.includes("--draft")) {
  out("https://github.test/pull/1");
  process.exit(0);
}
if (args[0] === "workflow" && args[1] === "run" && args[2] === "publish-mcp-registry.yml") {
  process.exit(0);
}
if (args[0] === "workflow" && args[1] === "run" && args[2] === "promote-release.yml") {
  if (args[args.indexOf("--ref") + 1] !== "main" || !args.includes("beta_tag=" + scenario.promoteFrom)) { err("unsafe promotion dispatch: " + args.join(" ")); process.exit(2); }
  state.dispatched = true;
  save();
  process.exit(0);
}
if (args[0] === "run" && args[1] === "list" && args.includes("promote-release.yml")) {
  if (!state.dispatched) { err("run list queried before dispatch"); process.exit(2); }
  out([
    { databaseId: 777, displayTitle: "Promote Desktop Beta " + scenario.promoteFrom, headBranch: "main", headSha: "f".repeat(40), event: "workflow_dispatch", createdAt: "2000-01-01T00:00:00Z" },
    { databaseId: 12345, displayTitle: "Promote Desktop Beta " + scenario.promoteFrom, headBranch: "main", headSha: "f".repeat(40), event: "workflow_dispatch", createdAt: new Date().toISOString(), url: "https://github.test/run/12345" },
  ]);
  process.exit(0);
}
if (args[0] === "workflow" && args[1] === "run") {
  if (args[2] !== "release-macos.yml" || !args.includes("--ref") || !args.includes("main") || !args.includes("tag=" + tag)) {
    err("unsafe dispatch args: " + args.join(" "));
    process.exit(2);
  }
  state.dispatched = true;
  save();
  process.exit(0);
}
if (args[0] === "run" && args[1] === "list") {
  if (!state.dispatched) {
    err("run list queried before trusted workflow dispatch");
    process.exit(2);
  }
  state.runListCalls += 1;
  save();
  if (scenario.neverAppears || state.runListCalls <= (scenario.emptyAttempts ?? 0)) {
    out([]);
    process.exit(0);
  }
  if (!args.includes("--event") || !args.includes("workflow_dispatch")) {
    err("missing workflow_dispatch event filter");
    process.exit(2);
  }
  if (args.includes("--commit") || args[args.indexOf("--branch") + 1] !== "main") {
    err("the release runs main's head, so it is listed on main, not by the tag's commit: " + args.join(" "));
    process.exit(2);
  }
  // Main's head, not the tag's commit.
  const mainHead = "f".repeat(40);
  out([
    { databaseId: 99999, displayTitle: "Unrelated maintenance", headBranch: "main", headSha: mainHead, event: "workflow_dispatch", workflowName: "Release Desktop", createdAt: new Date().toISOString() },
    { databaseId: 777, displayTitle: "Release Desktop " + tag, headBranch: "main", headSha: mainHead, event: "workflow_dispatch", workflowName: "Release Desktop", createdAt: "2000-01-01T00:00:00Z" },
    { databaseId: 12345, displayTitle: "Release Desktop " + tag, headBranch: "main", status: "in_progress", conclusion: "", url: "https://github.test/run/12345", headSha: mainHead, event: "workflow_dispatch", workflowName: "Release Desktop", createdAt: new Date().toISOString() },
  ]);
  process.exit(0);
}
if (args[0] === "run" && args[1] === "watch") {
  if (args[2] !== "12345" || !args.includes("--exit-status")) {
    err("unexpected watch args: " + args.join(" "));
    process.exit(2);
  }
  await new Promise((written) => process.stdout.write("watched\\n".repeat(scenario.watchLines ?? 1), written));
  process.exit(scenario.watchFails ? 1 : 0);
}
err("unexpected gh call: " + args.join(" "));
process.exit(2);
`,
  );
  chmodSync(binPath, 0o755);
  return binPath;
}

/** A program that notes each call in `log` and then does `body`. */
function writeNoted(file, name, log, body) {
  writeFileSync(file, `#!/bin/sh\necho "${name} $*" >> "${log}"\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

/**
 * Stand-ins for `git` and `pnpm` that note their calls, and behind them, first on PATH, traps for the
 * real programs. Regenerating the facts changes them when `factsChange` says so.
 */
function writeStandIns(root, { factsChange, factsFail }) {
  const noted = join(root, "programs.log");
  const traps = join(root, "traps");
  mkdirSync(traps);
  for (const name of ["gh", "git", "pnpm"]) writeNoted(join(traps, name), name, join(root, "trapped.log"), "exit 97");
  return {
    PATH: `${traps}${delimiter}${process.env.PATH}`,
    OATLAS_GIT_BIN: writeNoted(join(root, "stand-in-git"), "git", noted, `[ "$3" = worktree ] && mkdir -p "$7"
case "$1" in
  status) ${factsChange ? `echo " M ${RELEASE_FACTS_FILES[0]}"` : ":"} ;;
esac`),
    OATLAS_PNPM_BIN: writeNoted(join(root, "stand-in-pnpm"), "pnpm", noted, factsFail ? 'echo "release has no assets" >&2; exit 1' : "exit 0"),
  };
}

const linesOf = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : []);

/** `run` gets the environment of stand-ins, the calls `gh` got and the calls `git` and `pnpm` got. No case may reach a real program. */
function withFakeGh(scenario, run) {
  const root = mkdtempSync(join(tmpdir(), "omo-release-run-"));
  try {
    const standIns = { OATLAS_GH_BIN: writeFakeGh(root, scenario), ...writeStandIns(root, scenario) };
    run(standIns, () => JSON.parse(readFileSync(join(root, "state.json"), "utf8")).calls, () => linesOf(join(root, "programs.log")));
    assert.deepEqual(linesOf(join(root, "trapped.log")), [], "a real program was reached");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runReleaseRun(standIns, args = ["--tag=v0.1.0", `--sha=${admittedSha}`, "--attempts=2", "--interval-ms=1"]) {
  return spawnSync(process.execPath, ["scripts/desktop-release/watch-macos-release-run.mjs", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...standIns },
  });
}

test("a test that hands in no stand-in for gh, git or pnpm is refused before anything starts", () => {
  withFakeGh({}, (standIns, calls, programs) => {
    const names = ["OATLAS_GH_BIN", "OATLAS_GIT_BIN", "OATLAS_PNPM_BIN"];
    for (const missing of [...names.map((name) => [name]), names]) {
      const result = runReleaseRun({ ...standIns, ...Object.fromEntries(missing.map((name) => [name, ""])) });
      assert.equal(result.status, 1, missing.join());
      assert.ok(result.stderr.includes(`would reach the real repository: ${missing.join(" and ")} not set`), result.stderr);
    }
    // Started as `node <this file>`, the test runner sets no mark of its own; one stand-in is mark enough.
    const unmarked = runReleaseRun({ ...standIns, OATLAS_PNPM_BIN: "", NODE_TEST_CONTEXT: undefined });
    assert.match(unmarked.stderr, /OATLAS_PNPM_BIN not set/);
    assert.deepEqual([...calls(), ...programs()], []);
  });
});

test("a stable cut puts the changed /download facts on their own branch and opens a draft for them", () => {
  withFakeGh({ factsChange: true }, (standIns, calls, programs) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    const branch = "chore/download-facts-v0.1.0";
    const files = RELEASE_FACTS_FILES.join(" ");
    // The checkout the person works in is left alone: the facts are made in a worktree of main's own.
    assert.deepEqual(programs().map((call) => call.replace(/(--detach --quiet) \S+/, "$1 <own>")), [
      "git fetch --quiet --no-write-fetch-head origin main",
      `git ls-remote origin refs/heads/${branch}`,
      "git -c core.hooksPath=/dev/null worktree add --detach --quiet <own> origin/main",
      "pnpm download:release-facts -- --tag=v0.1.0",
      `git status --porcelain -- ${files}`,
      "pnpm install --frozen-lockfile --prefer-offline",
      `git add -- ${files}`,
      "git commit --quiet -m chore: point /download at v0.1.0",
      `git push --quiet origin HEAD:refs/heads/${branch}`,
      "git worktree prune",
    ]);
    assert.ok(calls().at(-1).startsWith(`pr create --draft --repo wlsdks/ontology-atlas --head ${branch} --base main`), calls().at(-1));
    assert.match(result.stdout, /refresh PR: https:\/\/github\.test\/pull\/1/);
  });
});

test("a stable cut whose /download facts already match commits and pushes nothing", () => {
  withFakeGh({}, (standIns, calls, programs) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /already match v0\.1\.0; nothing to open/);
    assert.deepEqual(programs().filter((call) => /^git (?:commit|push)/.test(call)), []);
  });
});

test("desktop release run dispatches the protected-main workflow and watches it", () => {
  withFakeGh({ emptyAttempts: 1 }, (standIns) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0", `--sha=${admittedSha}`, "--attempts=3", "--interval-ms=1"]);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /waiting for release-macos\.yml workflow_dispatch run/);
    assert.match(result.stdout, /watching release-macos\.yml run 12345/);
    assert.match(result.stdout, /completed successfully/);
    assert.match(result.stdout, /refreshing \/download for v0\.1\.0/);
  });
});

test("desktop release run follows a build that prints more than Node's 1 MB default", () => {
  // 2 MB: the default ended the command with `spawnSync gh ENOBUFS` after the release was dispatched.
  withFakeGh({ watchLines: 2 ** 18 }, (standIns) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /run 12345 completed successfully/);
  });
});

test("--refresh-only refreshes /download and dispatches nothing", () => {
  withFakeGh({}, (standIns, calls, programs) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0", "--refresh-only"]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(programs().includes("pnpm download:release-facts -- --tag=v0.1.0"), programs().join("\n"));
    assert.deepEqual(calls(), []);
  });
});

test("a refresh that fails says why and how to finish it, and the cut still ends well", () => {
  withFakeGh({ factsFail: true }, (standIns, calls, programs) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /could not regenerate .*: release has no assets/);
    assert.match(result.stdout, /pnpm desktop:release-run -- --tag=v0\.1\.0 --refresh-only/);
    assert.deepEqual(programs().filter((call) => /^git (?:commit|push)/.test(call)), []);
  });
});

test("desktop release run fails when the dispatched workflow run never appears", () => {
  withFakeGh({ neverAppears: true }, (standIns) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0", `--sha=${admittedSha}`, "--attempts=1", "--interval-ms=1"]);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /no release-macos\.yml workflow_dispatch run appeared/);
    assert.match(result.stderr, /dispatched from protected ref main/);
  });
});

test("desktop release run help describes protected-main dispatch and watch", () => {
  const stdout = execFileSync(process.execPath, ["scripts/desktop-release/watch-macos-release-run.mjs", "--help"], {
    cwd: process.cwd(),
    encoding: "utf8",
  });

  assert.match(stdout, /desktop:release-run/);
  assert.match(stdout, /workflow_dispatch/);
  assert.match(stdout, /protected ref/);
  assert.match(stdout, /refreshes what \/download says/);
  assert.match(stdout, /Merging\s+that PR is what moves the public download page/);
});

test("a cut starts the release and no check or build beside it", () => {
  withFakeGh({}, (standIns, calls) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(calls().filter((call) => call.startsWith("workflow run ")), ["workflow run release-macos.yml --repo wlsdks/ontology-atlas --ref main -f tag=v0.1.0"]);
  });
});

test("a beta cut never refreshes /download, and prints the promotion", () => {
  withFakeGh({ tag: "v0.1.0-beta.1" }, (standIns, calls) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0-beta.1", `--sha=${admittedSha}`, "--attempts=2", "--interval-ms=1"]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(calls().some((call) => call.startsWith("workflow run release-macos.yml") && call.includes("tag=v0.1.0-beta.1")));
    assert.match(result.stdout, /published as a beta release: a GitHub pre-release with no latest\.json/);
    assert.match(result.stdout, /git tag v0\.1\.0 "v0\.1\.0-beta\.1\^\{commit\}" && git push origin v0\.1\.0/);
    assert.match(result.stdout, /pnpm desktop:release-run -- --tag=v0\.1\.0 --promote-from=v0\.1\.0-beta\.1/);
    assert.doesNotMatch(result.stdout, /refreshing \/download/);
  });
});

test("promotion dispatches the promote workflow from main, watches this run, lists the registry and refreshes /download", () => {
  withFakeGh({ promoteFrom: "v0.1.0-beta.1" }, (standIns, calls) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0", "--promote-from=v0.1.0-beta.1", "--attempts=2", "--interval-ms=1"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /watching promote-release\.yml run 12345/);
    assert.ok(calls().some((call) => call === "workflow run publish-mcp-registry.yml --repo wlsdks/ontology-atlas --ref main -f tag=v0.1.0"));
    assert.equal(calls().some((call) => call.includes("release-macos.yml") || call.includes("e2e.yml")), false, "promotion must not cut or rebuild");
    assert.match(result.stdout, /refreshing \/download for v0\.1\.0/);
  });
});

test("refuses a tag outside the two shapes and a promotion that does not match its tag", () => {
  withFakeGh({}, (standIns, calls) => {
    const cases = [
      [["--tag=v0.1.0-rc.1"], /--tag must be vMAJOR\.MINOR\.PATCH or vMAJOR\.MINOR\.PATCH-beta\.N/],
      [["--tag=v0.2.0", "--promote-from=v0.1.0-beta.1"], /promotes to v0\.1\.0, not v0\.2\.0/],
      [["--tag=v0.1.0", "--promote-from=v0.1.0"], /--promote-from must name a beta tag/],
      [["--tag=v0.1.0-beta.1", "--refresh-only"], /nothing to refresh/],
    ];
    for (const [args, message] of cases) {
      const result = runReleaseRun(standIns, args);
      assert.equal(result.status, 1, args.join(" "));
      assert.match(result.stderr, message);
    }
    assert.deepEqual(calls(), []);
  });
});
