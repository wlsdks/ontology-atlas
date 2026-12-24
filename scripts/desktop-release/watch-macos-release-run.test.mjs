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
if (args[0] === "workflow" && args[1] === "run" && args[2] === "e2e.yml") {
  if (args[args.indexOf("--ref") + 1] !== tag) { err("browser suite dispatched on the wrong ref: " + args.join(" ")); process.exit(2); }
  process.exit(scenario.browserDispatchFails ? 1 : 0);
}
const gateWorkflows = ["checks.yml", "windows-beta-check.yml", "linux-check.yml"];
if (args[0] === "workflow" && args[1] === "run" && gateWorkflows.includes(args[2])) {
  if (args[args.indexOf("--ref") + 1] !== tag) { err("gate run dispatched on the wrong ref: " + args.join(" ")); process.exit(2); }
  process.exit(scenario.gateDispatchFails ? 1 : 0);
}
if (args[0] === "run" && args[1] === "list" && gateWorkflows.some((file) => args.includes(file))) {
  if (!args.includes("--commit") || !args.includes("${"a".repeat(40)}")) { err("gate runs listed without the tag's commit: " + args.join(" ")); process.exit(2); }
  if (scenario.gateListFails) process.exit(1);
  out(scenario.gateRuns?.[gateWorkflows.find((file) => args.includes(file))] ?? []);
  process.exit(0);
}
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
if (args[0] === "run" && args[1] === "list" && args.includes("e2e.yml")) {
  if (!args.includes("--commit") || !args.includes("${"a".repeat(40)}")) { err("browser runs listed without the tag's commit: " + args.join(" ")); process.exit(2); }
  out(scenario.browserRuns ?? []);
  process.exit(0);
}
if (args[0] === "workflow" && args[1] === "run" && args[2] === "build-release-files.yml") {
  if (args[args.indexOf("--ref") + 1] !== tag) { err("release files dispatched on the wrong ref: " + args.join(" ")); process.exit(2); }
  state.filesStarted = true;
  save();
  process.exit(0);
}
if (args[0] === "api" && String(args[1] ?? "").includes("/runs?event=workflow_dispatch")) {
  const runs = Object.entries(scenario.treeRuns ?? {}).filter(([file]) => args[1].includes("/" + file + "/")).map(([, run]) => run);
  if (state.filesStarted && args[1].includes("/build-release-files.yml/")) {
    state.filesListed = (state.filesListed ?? 0) + 1;
    save();
    // GitHub lists a dispatched run a moment after it accepted the dispatch.
    if (state.filesListed > 1) runs.push(scenario.startedFilesRun);
  }
  out({ workflow_runs: runs });
  process.exit(0);
}
if (args[0] === "api" && String(args[1] ?? "").includes("/artifacts")) {
  out((scenario.browserArtifacts ?? []).join("\\n"));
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
  // Main's head, not the tag's commit: the release builds an older commit main had.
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
  out("watched");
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
 * real programs. The clone holds the tag's `tree`, and regenerating the facts changes them when
 * `factsChange` says so.
 */
function writeStandIns(root, { tree, factsChange }) {
  const noted = join(root, "programs.log");
  const traps = join(root, "traps");
  mkdirSync(traps);
  for (const name of ["gh", "git", "pnpm"]) writeNoted(join(traps, name), name, join(root, "trapped.log"), "exit 97");
  return {
    PATH: `${traps}${delimiter}${process.env.PATH}`,
    OATLAS_GIT_BIN: writeNoted(join(root, "stand-in-git"), "git", noted, `case "$1" in
  rev-parse) ${tree ? `echo ${tree}` : "exit 1"} ;;
  status) ${factsChange ? `echo " M ${RELEASE_FACTS_FILES[0]}"` : ":"} ;;
esac`),
    OATLAS_PNPM_BIN: writeNoted(join(root, "stand-in-pnpm"), "pnpm", noted, "exit 0"),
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
    assert.deepEqual(programs().filter((call) => !call.startsWith("git rev-parse")), [
      "pnpm download:release-facts -- --tag=v0.1.0",
      `git status --porcelain -- ${files}`,
      "git fetch origin main --quiet",
      `git checkout -B ${branch} origin/main --quiet`,
      "pnpm download:release-facts -- --tag=v0.1.0",
      `git add -- ${files}`,
      "git commit --quiet -m chore: point /download at v0.1.0",
      `git push --quiet -u origin ${branch}`,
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
    assert.deepEqual(programs().filter((call) => /^git (?:checkout|commit|push)/.test(call)), []);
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

test("desktop release run gives gh room to stream a whole build", () => {
  const source = readFileSync("scripts/desktop-release/watch-macos-release-run.mjs", "utf8");
  /*
   * `gh run watch` streams for the length of the build. Node's 1 MB spawnSync default overflowed
   * with `spawnSync gh ENOBUFS` after the release had been dispatched, so the build finished while
   * the command meant to follow it never got there.
   */
  assert.match(source, /maxBuffer:\s*\d+\s*\*\s*1024\s*\*\s*1024/);
});

test("desktop release run can retry only the refresh, without releasing again", () => {
  /*
   * The worst of the three. When the refresh failed, the only way back to it was dispatching a
   * whole second release of a tag that had already published — a recovery path that costs a
   * duplicate signed build is not a recovery path.
   */
  const stdout = execFileSync(process.execPath, ["scripts/desktop-release/watch-macos-release-run.mjs", "--help"], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  assert.match(stdout, /--refresh-only/);

  const source = readFileSync("scripts/desktop-release/watch-macos-release-run.mjs", "utf8");
  assert.match(source, /options\.refreshOnly/);
  // The dispatch must sit behind the flag, not merely be mentioned near it.
  assert.match(source, /if \(options\.refreshOnly\)[\s\S]{0,200}refreshDownloadPage\(options\)/);
});

test("desktop release run reads its own helper's two return shapes", () => {
  /*
   * `run` answers with a string on success and with the raw spawn result when failure is allowed.
   * Reading `.status` off both crashed the refresh on its first outing with
   * `Cannot read properties of undefined (reading 'trim')`.
   */
  const source = readFileSync("scripts/desktop-release/watch-macos-release-run.mjs", "utf8");
  assert.match(source, /typeof result === "string"/);
  assert.doesNotMatch(source, /const attempt = run\(/);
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

test("a direct stable cut also starts the whole browser suite on its tag", () => {
  withFakeGh({}, (standIns, calls) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(calls().some((call) => call.startsWith("workflow run e2e.yml") && call.includes("--ref v0.1.0")), calls().join("\n"));
    assert.match(result.stdout, /started e2e\.yml on v0\.1\.0/);
  });
});

function browserRun(conclusion) {
  return {
    databaseId: 5,
    status: "completed",
    conclusion,
    createdAt: "2026-01-01T00:00:00Z",
    url: "https://github.test/run/5",
    event: "workflow_dispatch",
    displayTitle: "Browser suite: whole run",
  };
}

test("a stable cut whose commit already passed a whole browser run starts no second one", () => {
  withFakeGh({ browserRuns: [browserRun("success")] }, (standIns, calls) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(calls().some((call) => call.startsWith("workflow run e2e.yml")), false, calls().join("\n"));
    assert.match(result.stdout, /not starting e2e\.yml on v0\.1\.0: .*whole run and passed/);
  });
});

test("a stable cut whose newest browser run failed starts the suite again", () => {
  withFakeGh({ browserRuns: [browserRun("failure")] }, (standIns, calls) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(calls().some((call) => call.startsWith("workflow run e2e.yml") && call.includes("--ref v0.1.0")), calls().join("\n"));
  });
});

test("a beta cut starts the browser suite, never refreshes /download, and prints the promotion", () => {
  withFakeGh({ tag: "v0.1.0-beta.1" }, (standIns, calls) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0-beta.1", `--sha=${admittedSha}`, "--attempts=2", "--interval-ms=1"]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(calls().some((call) => call.startsWith("workflow run e2e.yml") && call.includes("--ref v0.1.0-beta.1")));
    assert.ok(calls().some((call) => call.startsWith("workflow run release-macos.yml") && call.includes("tag=v0.1.0-beta.1")));
    assert.match(result.stdout, /published as a beta release: a GitHub pre-release with no latest\.json/);
    assert.match(result.stdout, /git tag v0\.1\.0 "v0\.1\.0-beta\.1\^\{commit\}" && git push origin v0\.1\.0/);
    assert.match(result.stdout, /pnpm desktop:release-run -- --tag=v0\.1\.0 --promote-from=v0\.1\.0-beta\.1/);
    assert.doesNotMatch(result.stdout, /refreshing \/download/);
  });
});

const GATE_WORKFLOWS = ["checks.yml", "windows-beta-check.yml", "linux-check.yml"];
const pushRun = { databaseId: 7, status: "completed", conclusion: "success", createdAt: "2026-01-01T00:00:00Z", event: "push", displayTitle: "a merge" };
const gateRun = (overrides = {}) => ({ ...pushRun, databaseId: 8, event: "workflow_dispatch", displayTitle: "Checks: full set", ...overrides });

function startedGateRuns(calls) {
  return GATE_WORKFLOWS.filter((file) => calls.some((call) => call.startsWith(`workflow run ${file} `)));
}

test("a cut starts each CI run its gate needs before the release, when the commit has only push runs", () => {
  withFakeGh({ gateRuns: { "checks.yml": [pushRun], "windows-beta-check.yml": [pushRun] } }, (standIns, calls) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(startedGateRuns(calls()), GATE_WORKFLOWS, calls().join("\n"));
    const order = calls().filter((call) => call.startsWith("workflow run "));
    assert.equal(order.findIndex((call) => call.includes("release-macos.yml")), GATE_WORKFLOWS.length, order.join("\n"));
  });
});

test("a cut starts no CI run the commit already has going, passed or failed, and says how to rerun a failed one", () => {
  const gateRuns = {
    "checks.yml": [gateRun({ status: "in_progress", conclusion: "" })],
    "windows-beta-check.yml": [gateRun({ conclusion: "failure" })],
    "linux-check.yml": [pushRun],
  };
  withFakeGh({ gateRuns }, (standIns, calls) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(startedGateRuns(calls()), [], calls().join("\n"));
    assert.match(result.stdout, /gh run rerun 8 --failed/);
  });
});

test("a CI run that cannot be listed or started is reported and does not stop the cut", () => {
  for (const scenario of [{ gateListFails: true }, { gateDispatchFails: true }]) {
    withFakeGh(scenario, (standIns) => {
      const result = runReleaseRun(standIns);
      assert.equal(result.status, 0, result.stderr);
      for (const file of GATE_WORKFLOWS) {
        assert.ok(result.stdout.includes(`gh workflow run ${file} --repo wlsdks/ontology-atlas --ref v0.1.0`), result.stdout);
      }
    });
  }
});

test("a failed browser-suite dispatch is reported and does not stop the cut", () => {
  withFakeGh({ tag: "v0.1.0-beta.1", browserDispatchFails: true }, (standIns) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0-beta.1", `--sha=${admittedSha}`, "--attempts=2", "--interval-ms=1"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /start it yourself: gh workflow run e2e\.yml --repo wlsdks\/ontology-atlas --ref v0\.1\.0-beta\.1/);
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

/** A run of the release files on `tree`, as the GitHub API lists it. */
function filesRun(tree, overrides = {}) {
  return {
    id: 11, path: ".github/workflows/build-release-files.yml", event: "workflow_dispatch", status: "completed", conclusion: "success",
    created_at: "2026-12-20T10:00:00Z", head_sha: "a".repeat(40), head_commit: { tree_id: tree },
    repository: { full_name: "wlsdks/ontology-atlas" }, head_repository: { full_name: "wlsdks/ontology-atlas" }, ...overrides,
  };
}

test("a cut builds the tag's release files on the tag before the release, once GitHub lists that run", () => {
  const tree = "d".repeat(40);
  withFakeGh({ tree, startedFilesRun: filesRun(tree, { status: "queued", conclusion: null }) }, (standIns, calls) => {
    const result = runReleaseRun(standIns, ["--tag=v0.1.0", `--sha=${admittedSha}`, "--attempts=3", "--interval-ms=1"]);
    assert.equal(result.status, 0, result.stderr);
    const order = calls();
    const files = order.findIndex((call) => call.startsWith("workflow run build-release-files.yml") && call.includes("--ref v0.1.0"));
    const release = order.findIndex((call) => call.startsWith("workflow run release-macos.yml"));
    assert.ok(files > -1 && release > files, order.join("\n"));
    const listedAfterStart = order.slice(files, release).filter((call) => call.includes("/build-release-files.yml/runs?")).length;
    assert.ok(listedAfterStart >= 2, "it waits until GitHub lists the started run");
    assert.match(result.stdout, /watching release-macos\.yml run 12345/);
  });
});

test("desktop release run starts nothing the version branch already ran on the tag's tree", () => {
  const tree = "c".repeat(40);
  const prepared = (display_title) => ({
    id: 9, event: "workflow_dispatch", status: "completed", conclusion: "success", created_at: "2026-12-19T10:00:00Z", display_title,
    head_sha: "b".repeat(40), head_commit: { tree_id: tree }, head_repository: { full_name: "wlsdks/ontology-atlas" },
  });
  const treeRuns = {
    "checks.yml": prepared("Checks: full set"),
    "windows-beta-check.yml": prepared("Windows"),
    "linux-check.yml": prepared("Linux"),
    "e2e.yml": prepared("Browser suite: whole run"),
    "build-release-files.yml": filesRun(tree, { status: "in_progress", conclusion: null }),
  };
  withFakeGh({ tree, treeRuns }, (standIns, calls) => {
    const result = runReleaseRun(standIns);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(calls().filter((line) => line.startsWith("workflow run")).map((line) => line.split(" ")[2]), ["release-macos.yml"]);
  });
});
