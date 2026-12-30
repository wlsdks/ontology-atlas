import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";

import { systemsByHand } from "../../ci/rust-impact.mjs";
import { JOBS_OF_SYSTEM, PORTABLE_JOB } from "../../desktop/whole-rust-run.mjs";
import { choosePair, chooseRun } from "./find-release-files.mjs";
import { BUILDS, attestationArgs, boundSubjects, digestReports, expectedReleaseFiles, filesOfBuild, ghJson, sha256Of } from "./release-files.mjs";
import { judgeBothBuilds, judgeReleaseFiles, refusalAdvice, takenOutputs } from "./take-release-files.mjs";

const repo = "wlsdks/ontology-atlas";
const version = "9.8.7";
const sha = "a".repeat(40);
const built = "b".repeat(40);
const tree = "c".repeat(40);
const { windowsAndLinux, macos } = BUILDS;
const filesOf = (build) => filesOfBuild(build, version);
const here = path.dirname(fileURLToPath(import.meta.url));

/** A run of the GitHub API that may supply the release: of the Windows and Linux files, unless it says so. */
const runOf = (over = {}) => ({
  id: 77,
  path: windowsAndLinux.path,
  event: "workflow_dispatch",
  status: "completed",
  conclusion: "success",
  created_at: "2026-12-19T10:00:00Z",
  head_sha: built,
  head_commit: { tree_id: tree },
  repository: { full_name: repo },
  head_repository: { full_name: repo },
  ...over,
});
const macRunOf = (over = {}) => runOf({ id: 88, path: macos.path, ...over });
const mergeOnly = { status: "ahead", total_commits: 1, commits: [{ sha, parents: [{}, {}] }], files: [] };

/** What `gh attestation verify --format json` answers for a file of a build's folder: one statement about all of that run's. */
function attestationFor(file, over = {}) {
  const dir = path.dirname(path.dirname(file));
  const build = Object.values(BUILDS).find(({ folder }) => folder === path.basename(dir));
  const subject = Object.entries(filesOf(build)).flatMap(([artifact, names]) =>
    names.map((name) => ({ name, digest: { sha256: name === path.basename(file) && over.sha256 ? over.sha256 : sha256Of(path.join(dir, artifact, name)) } })));
  return [{
    verificationResult: {
      signature: {
        certificate: {
          runInvocationURI: `https://github.com/${repo}/actions/runs/${over.run ?? (build === macos ? 88 : 77)}/attempts/1`,
          buildTrigger: over.trigger ?? "workflow_dispatch",
        },
      },
      statement: { subject: (over.subjects ?? ((list) => list))(subject) },
    },
  }];
}

function withFiles(body) {
  const dir = mkdtempSync(path.join(tmpdir(), "release-files-"));
  try {
    for (const build of Object.values(BUILDS)) {
      for (const [artifact, names] of Object.entries(filesOf(build))) {
        mkdirSync(path.join(dir, build.folder, artifact), { recursive: true });
        for (const name of names) writeFileSync(path.join(dir, build.folder, artifact, name), `bytes of ${name}`);
      }
    }
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The verdict on one build's folder, of the Windows and Linux files unless `over` names the macOS build. */
const judge = (dir, { build = windowsAndLinux, ...over } = {}) => {
  const run = over.run ?? (build === macos ? macRunOf() : runOf());
  const judged = judgeReleaseFiles({
    build, repo, sha, runId: build === macos ? "88" : "77", version, dir: path.join(dir, build.folder), laterChanges: () => [], verify: (file) => attestationFor(file), ...over, run,
  });
  return { ...judged, run };
};
const judgeBoth = (dir) => judgeBothBuilds([judge(dir), judge(dir, { build: macos })]);

test("files two dispatched runs built from the release's tree are taken, with the digests the signing jobs check", () => {
  withFiles((dir) => {
    const { problems, digests, builtTree } = judgeBoth(dir);
    assert.deepEqual(problems, []);
    assert.equal(Object.keys(digests).length, 10);
    const outputs = takenOutputs(digests, version, builtTree);
    assert.match(outputs, new RegExp(`^built_tree=${tree}$`, "m"));
    assert.match(outputs, new RegExp(`^macos_sha256=${sha256Of(path.join(dir, "macos/release-files-macos/macos-unsigned.tar"))}$`, "m"));
    // Every file leaves under some output, or the job that downloads it has nothing to compare it with.
    const reported = [...outputs.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map(([, sha256, name]) => [name, sha256]);
    assert.deepEqual({ ...Object.fromEntries(reported), "macos-unsigned.tar": digests["macos-unsigned.tar"] }, digests);
    assert.equal(reported.length, Object.keys(digests).length - 1);
  });
});

test("the two builds hold every file of a release, each once", () => {
  const parts = Object.values(BUILDS).map(filesOf);
  assert.deepEqual(Object.assign({}, ...parts), expectedReleaseFiles(version));
  assert.equal(parts.flatMap(Object.keys).length, Object.keys(expectedReleaseFiles(version)).length);
});

test("files of two trees are no release, though each run built its own well", () => {
  withFiles((dir) => {
    const one = judge(dir);
    const two = (tree_id) => judge(dir, { build: macos, run: macRunOf({ head_commit: { tree_id } }) });
    const torn = judgeBothBuilds([one, two("d".repeat(40))]);
    assert.match(torn.problems.join("\n"), /name no single tree they built: c{40} and d{40}/);
    assert.equal(torn.unanswered, false);
    const nameless = { ...one, run: { ...one.run, head_commit: null } };
    assert.match(judgeBothBuilds([nameless, two(undefined)]).problems.join("\n"), /name no single tree/);
  });
});

test("the staging job refuses a file that changed after it was verified or signed", () => {
  withFiles((dir) => {
    const { jobs } = parse(readFileSync(".github/workflows/release-macos.yml", "utf8"));
    const run = (script, cwd, env) => spawnSync("bash", ["-euo", "pipefail", "-c", script], { cwd, env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
    const taken = takenOutputs(judgeBoth(dir).digests, version, tree);
    // What the signing job uploads; it reports the digests of each folder with a step of its own.
    const signed = { app: "signed/release-upload", program: "signed/mcp-program" };
    const macosFiles = [`ontology-atlas_${version}_aarch64.dmg`, `ontology-atlas_${version}_aarch64.dmg.sha256`, `ontology-atlas_${version}_aarch64.app.tar.gz`, `ontology-atlas_${version}_aarch64.app.tar.gz.sig`, `Ontology-Atlas-${version}-aarch64.dSYM.zip`];
    for (const folder of Object.values(signed)) mkdirSync(path.join(dir, folder), { recursive: true });
    for (const name of macosFiles) writeFileSync(path.join(dir, signed.app, name), `signed bytes of ${name}`);
    writeFileSync(path.join(dir, signed.program, "ontology-atlas-mcp-x86_64-apple-darwin"), "signed program");
    /** The output `name` of `job` as a later job reads it: from the step that wrote it, not from the artifact. */
    const outputOf = (job, name) => {
      const [, step, output] = /^\$\{\{ steps\.(\w+)\.outputs\.(\w+) \}\}$/.exec(jobs[job].outputs[name]);
      let written = taken;
      if (job !== "take-release-files") {
        const file = path.join(dir, `${step}-output`);
        const reported = run(jobs[job].steps.find(({ id }) => id === step).run, path.join(dir, "signed"), { GITHUB_OUTPUT: file, RUNNER_TEMP: path.join(dir, "signed") });
        assert.equal(reported.status, 0, reported.stderr);
        written = readFileSync(file, "utf8");
      }
      return new RegExp(`^${output}<<SHA256SUMS\\n([\\s\\S]*?)\\nSHA256SUMS$`, "m").exec(written)[1];
    };
    const step = jobs["stage-macos"].steps.find(({ run: script }) => script?.includes("require release-assets/windows"));
    const env = Object.fromEntries(Object.entries(step.env).map(([name, from]) => {
      const [, job, output] = /^\$\{\{ needs\.([\w-]+)\.outputs\.(\w+) \}\}$/.exec(from);
      return [name, outputOf(job, output)];
    }));
    const copies = {
      "release-assets/ontology-atlas-macos-aarch64": [signed.app],
      "release-assets/windows": ["windows-linux/release-files-windows"],
      ".tmp/mcp-programs/macos-x64": [signed.program],
      ".tmp/mcp-programs/windows": ["windows-linux/release-files-mcp-windows-x64"],
      ".tmp/mcp-programs/linux": ["windows-linux/release-files-mcp-linux-x64", "windows-linux/release-files-mcp-linux-arm64"],
    };
    for (const [to, from] of Object.entries(copies)) for (const part of from) cpSync(path.join(dir, part), path.join(dir, to), { recursive: true });
    const stage = () => run(step.run, dir, env);
    assert.equal(stage().status, 0, stage().stderr);
    for (const to of Object.keys(copies)) {
      for (const name of readdirSync(path.join(dir, to))) {
        const file = path.join(dir, to, name);
        const bytes = readFileSync(file);
        writeFileSync(file, "other bytes");
        assert.notEqual(stage().status, 0, `${name} was taken with other bytes`);
        writeFileSync(file, bytes);
      }
      writeFileSync(path.join(dir, to, "extra"), "");
      assert.notEqual(stage().status, 0, `${to} was taken with a file nobody verified`);
      rmSync(path.join(dir, to, "extra"));
    }
    assert.equal(stage().status, 0);
    // A job that reported nothing is refused, not taken as nothing to compare.
    for (const name of Object.keys(env)) assert.notEqual(run(step.run, dir, { ...env, [name]: "" }).status, 0, `${name} was empty`);
  });
});

/** Each planted mismatch, and the words its refusal must name it with. */
const PLANTED = {
  "the macOS build's run": [{ run: runOf({ path: macos.path }) }, /it ran \.github\/workflows\/build-release-files-macos\.yml/],
  "another workflow": [{ run: runOf({ path: ".github/workflows/windows-beta-check.yml" }) }, /it ran \.github\/workflows\/windows-beta-check\.yml/],
  "a pull request's run": [{ run: runOf({ event: "pull_request" }) }, /started by pull_request/],
  "a fork's run": [{ run: runOf({ head_repository: { full_name: "someone/ontology-atlas" } }) }, /its source is someone\/ontology-atlas/],
  "a failed run": [{ run: runOf({ conclusion: "failure" }) }, /it is failure, not a success/],
  "an answer about another run": [{ run: runOf({ id: 78 }) }, /answered about run 78, not 77/],
  "a later change that ships": [{ laterChanges: () => ["commit eeeeeeeeeeee changed src/app.ts"] }, /commit e{12} changed src\/app\.ts/],
  "no attestation": [{ verify: () => [] }, /ontology-atlas-mcp\S*: no verified attestation/],
  "an attestation gh refused": [
    { verify: () => { throw new Error("gh attestation verify failed: HTTP 404"); } },
    /ontology-atlas-mcp\S*: gh attestation verify failed: HTTP 404/,
  ],
  "an attestation from another run": [{ verify: (file) => attestationFor(file, { run: 770 }) }, /attested by https:\S+\/runs\/770\//],
  "an attestation from a push run": [{ verify: (file) => attestationFor(file, { trigger: "push" }) }, /its run was started by push/],
  "a digest other than the file's": [{ verify: (file) => attestationFor(file, { sha256: "0".repeat(64) }) }, /attested with another digest/],
  "a name attested twice": [
    { verify: (file) => attestationFor(file, { subjects: (list) => [...list, { ...list[0], digest: { sha256: "0".repeat(64) } }] }) },
    /attestation subject not bound to the job that built it: \S+ twice/,
  ],
  "a name no job builds": [
    { verify: (file) => attestationFor(file, { subjects: (list) => [...list, { name: "other.tar", digest: { sha256: "0".repeat(64) } }] }) },
    /attestation subject not bound to the job that built it: other\.tar/,
  ],
  "a name of the other build": [
    { verify: (file) => attestationFor(file, { subjects: (list) => [...list, { name: "macos-unsigned.tar", digest: { sha256: "0".repeat(64) } }] }) },
    /attestation subject not bound to the job that built it: macos-unsigned\.tar/,
  ],
  "an attestation that leaves a file out": [
    { verify: (file) => attestationFor(file, { subjects: (list) => list.filter(({ name }) => !name.endsWith(".deb")) }) },
    /attestation subject not bound to the job that built it: no \S+\.deb/,
  ],
};
for (const [name, [over, reason]] of Object.entries(PLANTED)) {
  test(`refuses ${name}`, () => {
    withFiles((dir) => assert.match(judge(dir, over).problems.join("\n"), reason));
  });
}

/** What GitHub's `needs` context says when every job of `build` reported its own files. */
function needsOf(change = () => {}, build = windowsAndLinux) {
  const needs = {};
  for (const { job, output, names } of digestReports(build, version)) {
    needs[job] ??= { result: "success", outputs: {} };
    needs[job].outputs[output] = names.map((name) => `${"1".repeat(64)}  ${name}`).join("\n");
  }
  if (build === windowsAndLinux) needs["build-linux"].outputs.mcp_program_sha256 = "2".repeat(64);
  change(needs);
  return needs;
}

test("each build attests its own names once each, from the job that builds them", () => {
  for (const build of Object.values(BUILDS)) {
    const bound = boundSubjects(build, needsOf(undefined, build), version);
    assert.deepEqual(bound.problems, []);
    assert.deepEqual(bound.lines.map((line) => line.slice(66)).sort(), Object.values(filesOf(build)).flat().sort());
  }
  const { problems, lines } = boundSubjects(windowsAndLinux, needsOf(), version);
  // Git for Windows marks a binary read with `*`.
  const marked = boundSubjects(windowsAndLinux, needsOf((needs) => (needs["build-windows"].outputs.sha256sums = needs["build-windows"].outputs.sha256sums.replaceAll("  ", " *"))), version);
  assert.deepEqual(marked, { problems, lines });
});

const linux = filesOf(windowsAndLinux)["release-files-linux"];
/** Each planted report of a build job, and the words its refusal must name it with. */
const REPORTS = {
  "a name of another job": [(needs) => (needs["build-linux"].outputs.sha256sums += `\n${"3".repeat(64)}  macos-unsigned.tar`), /build-linux reported macos-unsigned\.tar/],
  "only a name of another job": [(needs) => (needs["build-linux"].outputs.sha256sums = `${"3".repeat(64)}  macos-unsigned.tar`), /build-linux reported macos-unsigned\.tar[\s\S]*build-linux did not report/],
  "a name twice": [(needs) => (needs["build-linux"].outputs.sha256sums += `\n${"3".repeat(64)}  ${linux[0]}`), /build-linux reported \S+ twice/],
  "a name missing": [(needs) => (needs["build-windows"].outputs.sha256sums = needs["build-windows"].outputs.sha256sums.split("\n").slice(1).join("\n")), /build-windows did not report/],
  "a line that is no digest": [(needs) => (needs["build-linux"].outputs.sha256sums = linux[0]), /build-linux reported a line that is no digest/],
  "no report at all": [(needs) => delete needs["build-mcp-programs"], /build-mcp-programs did not report/],
};
for (const [name, [change, reason]] of Object.entries(REPORTS)) {
  test(`a build job's report is refused for ${name}`, () => {
    const { problems } = boundSubjects(windowsAndLinux, needsOf(change), version);
    assert.match(problems.join("\n"), reason);
    assert.match(problems.join("\n"), /attestation subject not bound to the job that built it/);
  });
}

test("the binding command writes the checked lines, and nothing for a report it refuses", () => {
  const bind = (needs, build = windowsAndLinux) => command("bind-release-digests.mjs", [`--workflow=${build.file}`], {}, { NEEDS: JSON.stringify(needs), RELEASE_FILES_VERSION: version });
  const bound = bind(needsOf());
  assert.equal(bound.status, 0, bound.stderr);
  assert.match(bound.output, /^subjects<<SUBJECTS\n(?:[0-9a-f]{64} {2}\S+\n){8}SUBJECTS\n$/);
  assert.match(bind(needsOf(undefined, macos), macos).output, /^subjects<<SUBJECTS\n(?:[0-9a-f]{64} {2}\S+\n){2}SUBJECTS\n$/);
  assert.equal(bind(needsOf(), { file: "checks.yml" }).status, 1);
  const refused = bind(needsOf(REPORTS["a name of another job"][0]));
  assert.deepEqual([refused.status, refused.output], [1, ""]);
});

test("refuses a missing file, an extra file and an unknown artifact before it verifies any", () => {
  const verify = () => assert.fail("verified a folder that is not the expected list");
  withFiles((dir) => {
    writeFileSync(path.join(dir, "macos", "release-files-macos", "extra.dylib"), "x");
    assert.match(judge(dir, { build: macos, verify }).problems.join("\n"), /release-files-macos holds extra\.dylib, macos-unsigned\.tar/);
  });
  withFiles((dir) => {
    rmSync(path.join(dir, "windows-linux", "release-files-windows"), { recursive: true });
    mkdirSync(path.join(dir, "windows-linux", "release-files-more"));
    assert.match(judge(dir, { verify }).problems.join("\n"), /release-files-windows holds nothing[\s\S]*unknown artifacts: release-files-more/);
  });
});

test("gh is asked for the build's workflow at the built commit, as source and as signer, on a GitHub-hosted runner", () => {
  const line = attestationArgs({ file: "f", repo, commit: built, build: macos }).join(" ");
  assert.equal(
    line,
    `attestation verify f --repo ${repo} --signer-workflow ${repo}/${macos.path} --source-digest ${built} --signer-digest ${built} --deny-self-hosted-runners --format json`,
  );
});

test("the newest finished run of the tree is found, and each unfit one is passed over with its reason", () => {
  const said = [];
  const ask = (runs, over = {}) =>
    chooseRun({ build: windowsAndLinux, runs, repo, tree, sha, laterChanges: () => [], artifactsOf: () => Object.keys(filesOf(windowsAndLinux)), log: (line) => said.push(line), ...over });
  const older = runOf({ id: 1, created_at: "2026-12-18T10:00:00Z" });
  assert.equal(ask([older, runOf()]).run.id, 77);
  assert.equal(ask([older, runOf({ conclusion: "failure" })]).run.id, 1);
  const otherTree = runOf({ id: 2, created_at: "2026-12-20T10:00:00Z", head_commit: { tree_id: "d".repeat(40) } });
  assert.equal(ask([otherTree]).run.id, 2);
  assert.equal(ask([otherTree, runOf()]).run.id, 77, "a run of the exact tree comes before a newer one of another");
  assert.equal(ask([otherTree], { laterChanges: () => ["commit e changed src/app.ts"] }).run, null);
  assert.equal(ask([{ ...otherTree, status: "in_progress", conclusion: null }], { laterChanges: () => ["commit e changed src/app.ts"] }).going, null);
  assert.equal(ask([runOf()], { artifactsOf: () => ["release-files-windows"] }).run, null);
  assert.match(said.join("\n"), /run 77 is not taken: it is failure[\s\S]*no longer keeps [^\n]*release-files-linux/);
  const going = ask([runOf({ status: "in_progress", conclusion: null })]);
  assert.equal(going.run, null);
  assert.equal(going.going.id, 77);
  // Waiting on a run that could never be taken would only lose the time.
  assert.equal(ask([runOf({ status: "queued", conclusion: null, head_repository: { full_name: "someone/x" } })]).going, null);
});

test("both builds are taken from one tree, and the macOS build's tree decides which", () => {
  const other = { head_commit: { tree_id: "d".repeat(40) } };
  const ask = (runs) => {
    const { macos: mac, windowsAndLinux: rest, builtTree } = choosePair({
      runsOf: (build) => runs.filter((run) => run.path === build.path), repo, tree, sha, laterChanges: () => [], artifactsOf: () => Object.keys(expectedReleaseFiles(version)),
    });
    return [mac.run?.id, rest.run?.id, builtTree];
  };
  assert.deepEqual(ask([runOf(), macRunOf()]), [88, 77, tree]);
  // A test was repaired after both were built: the pair of the older tree still stands.
  assert.deepEqual(ask([runOf(other), macRunOf(other)]), [88, 77, "d".repeat(40)]);
  // Windows and Linux were built again since; the app of the older tree asks for the pair it was built with.
  assert.deepEqual(ask([runOf({ id: 78 }), runOf(other), macRunOf(other)]), [88, 77, "d".repeat(40)]);
  // Its partner is gone, so nothing older is worth keeping: the release's own tree is built whole.
  assert.deepEqual(ask([runOf({ id: 78 }), macRunOf(other)]), [undefined, 78, tree]);
  // Before any macOS build, an older tree's files would tie the macOS build to a tree nobody can build again.
  assert.deepEqual(ask([runOf(other)]), [undefined, undefined, tree]);
});

const unanswered = () => Object.assign(new Error("gh api failed: HTTP 502: Server Error"), { unanswered: true });

/** Asks `ghJson` through a `gh` that fails with `failure` until its `answersAt`-th call. */
function asked(failure, answersAt) {
  const dir = mkdtempSync(path.join(tmpdir(), "release-files-gh-"));
  const gh = path.join(dir, "gh");
  const count = path.join(dir, "count");
  writeFileSync(gh, `#!/usr/bin/env node
const fs = require("node:fs");
const calls = fs.existsSync(${JSON.stringify(count)}) ? fs.readFileSync(${JSON.stringify(count)}, "utf8").length + 1 : 1;
fs.writeFileSync(${JSON.stringify(count)}, "x".repeat(calls));
if (calls >= ${answersAt}) { process.stdout.write("[1]"); process.exit(0); }
process.stderr.write(${JSON.stringify(failure)});
process.exit(1);
`);
  chmodSync(gh, 0o755);
  const before = process.env.OATLAS_GH_BIN;
  process.env.OATLAS_GH_BIN = gh;
  const waits = [];
  let answer;
  try {
    answer = ghJson(["api", "x"], { wait: (ms) => waits.push(ms) });
  } catch (error) {
    answer = error;
  } finally {
    if (before === undefined) delete process.env.OATLAS_GH_BIN;
    else process.env.OATLAS_GH_BIN = before;
  }
  const calls = readFileSync(count, "utf8").length;
  rmSync(dir, { recursive: true, force: true });
  return { answer, calls, waits };
}

test("a question GitHub did not answer is asked three times at most, and a refusal once", () => {
  const recovered = asked("gh: Server Error (HTTP 502)", 3);
  assert.deepEqual([recovered.answer, recovered.calls, recovered.waits.length], [[1], 3, 2]);
  const outage = asked("error connecting to api.github.com", 99);
  assert.deepEqual([outage.calls, outage.answer.unanswered], [3, true]);
  const refused = asked("gh: Not Found (HTTP 404)", 2);
  assert.deepEqual([refused.calls, refused.answer.unanswered], [1, false]);
});

test("a refusal says to rerun the job only when every reason is an unanswered question", () => {
  withFiles((dir) => {
    const silent = judge(dir, { verify: () => { throw unanswered(); } });
    assert.equal(silent.unanswered, true);
    assert.match(refusalAdvice({ unanswered: true }), /rerun this job/i);
    const both = judge(dir, { verify: (file) => { if (file.endsWith(".deb")) throw unanswered(); return attestationFor(file, { run: 770 }); } });
    assert.equal(both.unanswered, false);
    assert.match(refusalAdvice({ unanswered: false }), /delete the run it names/);
    const good = judge(dir, { build: macos });
    assert.deepEqual([[silent, good], [good, silent], [silent, both], [good, good]].map((pair) => judgeBothBuilds(pair).unanswered), [true, true, false, false]);
  });
});

/** Runs one of the folder's commands against a `gh` that answers from `answers`, keyed by a part of its arguments, with stand-ins for `git` and `pnpm` first on PATH. */
/** Runs a command against stand-ins; an answer `{ inTurn }` holds one for each time it is asked, the last for good. */
function command(script, args, answers, env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "release-files-cli-"));
  const gh = path.join(dir, "gh");
  const calls = path.join(dir, "calls");
  writeFileSync(calls, "");
  writeFileSync(gh, `#!/usr/bin/env node
const line = process.argv.slice(2).join(" ");
require("node:fs").appendFileSync(${JSON.stringify(calls)}, line + "\\n");
for (const [part, answer] of ${JSON.stringify(Object.entries(answers))}) {
  if (!line.includes(part)) continue;
  const asked = require("node:fs").readFileSync(${JSON.stringify(calls)}, "utf8").split("\\n").filter((each) => each.includes(part)).length;
  const now = answer?.inTurn ? answer.inTurn[Math.min(asked, answer.inTurn.length) - 1] : answer;
  process.stdout.write(JSON.stringify(now));
  process.exit(0);
}
process.stderr.write("HTTP 404: " + line);
process.exit(1);
`);
  chmodSync(gh, 0o755);
  for (const tool of ["git", "pnpm"]) {
    writeFileSync(path.join(dir, tool), `#!/bin/sh\necho "${tool} $*" >> '${calls}'\ncase "$STAND_IN_FAILS" in *"$1"*) [ -n "$STAND_IN_FAILS" ] && exit 1 ;; esac\n[ ${tool} = git ] && echo "\${STAND_IN_TREE}"\nexit 0\n`);
    chmodSync(path.join(dir, tool), 0o755);
  }
  const output = path.join(dir, "output");
  const result = spawnSync(process.execPath, [path.join(here, script), ...args], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, STAND_IN_TREE: tree, STAND_IN_FAILS: "", OATLAS_GH_BIN: gh, GITHUB_OUTPUT: output, ...env },
  });
  const seen = { ...result, calls: readFileSync(calls, "utf8").trim().split("\n"), output: existsSync(output) ? readFileSync(output, "utf8") : "" };
  rmSync(dir, { recursive: true, force: true });
  return seen;
}

/** The artifacts both builds keep, their runs as listed, and nothing but a merge since. */
const finished = (...runs) => ({
  "/artifacts": { artifacts: Object.keys(expectedReleaseFiles(version)).map((name) => ({ name, expired: false })) },
  "build-release-files.yml/runs": { workflow_runs: runs.filter((run) => run.path === windowsAndLinux.path) },
  "build-release-files-macos.yml/runs": { workflow_runs: runs.filter((run) => run.path === macos.path) },
});

test("the finding command answers with both runs, and refuses with the way on when one is missing or unread", () => {
  const args = [`--sha=${sha}`, `--tree=${tree}`];
  const found = command("find-release-files.mjs", args, { ...finished(runOf(), macRunOf()), "/compare/": mergeOnly });
  assert.equal(found.output, "windows_linux_run=77\nmacos_run=88\n", found.stderr);
  const half = command("find-release-files.mjs", args, { ...finished(runOf()), "/compare/": mergeOnly });
  assert.deepEqual([half.status, half.output], [1, ""]);
  assert.match(half.stderr, /no finished run of build-release-files-macos\.yml built[\s\S]*desktop:release-prepare/);
  const unread = command("find-release-files.mjs", args, {});
  assert.deepEqual([unread.status, unread.output], [1, ""]);
});

test("the taking command exits 1 and reports no digest when no attestation answers", () => {
  withFiles((dir) => {
    const args = [`--sha=${sha}`, `--tree=${tree}`, "--windows-linux-run=77", "--macos-run=88", `--dir=${dir}`, `--version=${version}`];
    const refused = command("take-release-files.mjs", args, { "actions/runs/77": runOf(), "actions/runs/88": macRunOf(), "/compare/": mergeOnly });
    assert.equal(refused.status, 1);
    assert.equal(refused.output, "");
    assert.match(refused.stderr, /these files may not be released:[\s\S]*HTTP 404/);
  });
});

/** Which jobs of a Rust run on these systems ran, all of them with `conclusion`. */
const rustJobs = (systems, conclusion = "success") =>
  [...(systems.includes("linux") ? [PORTABLE_JOB] : []), ...systems.flatMap((system) => JOBS_OF_SYSTEM[system])].map((name) => ({ name, conclusion }));

const PREPARED = { checks: "success", browser: "success", rust: "success", files: "success", macRust: null, macFiles: null };

/** GitHub's answers about a commit whose runs concluded so: `""` is a run still going, `null` none at all. */
function answersAbout(over = {}) {
  const { checks, browser, rust, files, macRust, macFiles } = { ...PREPARED, ...over };
  const row = (databaseId, displayTitle, conclusion) =>
    (conclusion === null ? [] : [{ databaseId, displayTitle, conclusion, status: conclusion ? "completed" : "in_progress", createdAt: "2026-12-29T04:00:00Z", event: "workflow_dispatch" }]);
  const state = (conclusion) => ({ status: conclusion ? "completed" : "in_progress", conclusion: conclusion || null, run_attempt: 1, updated_at: "2026-12-29T01:00:00Z" });
  return {
    "commits/release%2Fv9.8.7": { sha: built, commit: { tree: { sha: tree } } },
    "contents/.github?": [{ name: "workflows", sha: "e".repeat(40) }],
    "releases/latest": { tag_name: "v9.8.6" },
    "compare/v9.8.6...": { status: "ahead" },
    ...finished(...(files === null ? [] : [runOf(state(files))]), ...(macFiles === null ? [] : [macRunOf(state(macFiles))])),
    "--workflow checks.yml": row(1, "Checks: full set", checks),
    "--workflow e2e.yml": row(2, "Browser suite: whole run", browser),
    "--workflow windows-beta-check.yml": [...row(4, "Rust Checks of windows linux", rust), ...row(5, "Rust Checks of macos", macRust)],
    "run view 4": { jobs: rustJobs(["windows", "linux"], rust) },
    "run view 5": { jobs: rustJobs(["macos"], macRust) },
    "/actions/runs?event=pull_request": { workflow_runs: [] },
    "/runs?event": { workflow_runs: [] },
    "/attempts/1/jobs": { jobs: [] },
    "workflow run": "",
    // A run that failed long ago, so nobody is about to ask for it again.
    ...Object.fromEntries([1, 2, 4, 5, 77, 88, 30].map((id) => [`actions/runs/${id}`, { id, ...state("failure") }])),
  };
}
/** The macOS work done, for a case about the rest. */
const MAC_DONE = { macRust: "success", macFiles: "success" };
const PREPARE = ["--", "--ref=release/v9.8.7", "--wait-minutes=0"];
const prepare = (over, answers = {}, env = {}) => command("prepare-release.mjs", PREPARE, { ...answers, ...answersAbout(over) }, env);
const started = ({ calls }) => calls.filter((line) => line.startsWith("workflow run"));
const startedBy = (result) => started(result).map((line) => line.split(" ")[2]);

test("preparing starts all that is missing at once, the macOS work with it", () => {
  const first = prepare({ checks: null, browser: null, rust: null, files: null });
  assert.deepEqual(startedBy(first), ["checks.yml", "e2e.yml", "windows-beta-check.yml", "windows-beta-check.yml", "build-release-files.yml", "build-release-files-macos.yml"]);
  assert.equal(first.status, 1);
  assert.match(first.stderr, /the checks are not finished[\s\S]*Run this again to go on/);
  // A version branch is no `main`, so the systems have to be named, and `rust-impact.mjs` takes these words.
  assert.match(started(first)[2], / --ref release\/v9\.8\.7 -f systems=windows linux$/);
  assert.match(started(first)[3], / --ref release\/v9\.8\.7 -f systems=macos$/);
  assert.deepEqual(systemsByHand({ systems: "windows linux", ref: "refs/heads/release/v9.8.7" }), ["windows", "linux"]);
});

test("the macOS work waits for nothing that is still going, and nothing starts beside a red run", () => {
  for (const name of ["checks", "browser", "rust", "files"]) {
    const going = prepare({ [name]: "" });
    assert.equal(going.status, 1);
    assert.deepEqual(startedBy(going), ["windows-beta-check.yml", "build-release-files-macos.yml"], name);
    const red = prepare({ [name]: "failure" });
    assert.equal(red.status, 1);
    assert.deepEqual(startedBy(red), [], `something was started beside a red run of ${name}`);
  }
});

test("preparing ends well only when the macOS work is green too, and then starts nothing", () => {
  const ready = prepare(MAC_DONE);
  assert.equal(ready.status, 0, ready.stderr);
  assert.deepEqual(startedBy(ready), []);
  assert.match(ready.stdout, new RegExp(`ready: ${built}`));
  for (const over of [{ macRust: "" }, { macFiles: "" }, { macRust: "failure" }, { macFiles: "failure" }]) {
    assert.equal(prepare({ ...MAC_DONE, ...over }).status, 1, JSON.stringify(over));
  }
  assert.match(prepare({ ...MAC_DONE, macFiles: "failure" }).stderr, /run 88 of build-release-files-macos\.yml concluded failure[\s\S]*gh run rerun 88 --failed/);
});

test("main moving on costs nothing, except when its workflows are no longer the branch's", () => {
  const workflows = (sha) => [{ name: "workflows", sha }];
  const askedOf = (over) => command("prepare-release.mjs", PREPARE, { ...answersAbout(over), "contents/.github?": { inTurn: [workflows("1"), workflows("2")] } });
  assert.equal(startedBy(prepare({})).length, 2);
  for (const refused of [askedOf({}), askedOf(MAC_DONE)]) {
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /main's \.github\/workflows are not release\/v9\.8\.7's/);
    assert.deepEqual(startedBy(refused), []);
  }
});

test("a stable release published meanwhile stops the preparation before a start and before the landing", () => {
  for (const over of [{}, MAC_DONE]) {
    const refused = command("prepare-release.mjs", PREPARE, { ...answersAbout(over), "compare/v9.8.6...": { status: "diverged" } });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /release\/v9\.8\.7 does not contain v9\.8\.6, the newest stable release/);
    assert.deepEqual(startedBy(refused), []);
  }
});

const waiting = (answers) => command("prepare-release.mjs", ["--", "--ref=release/v9.8.7", "--wait-minutes=1", "--poll-seconds=0"], answers);

test("preparing waits for what it started, and starts it once", () => {
  const answers = answersAbout({ macRust: "success" });
  const [passed] = answers["--workflow checks.yml"];
  const underway = { ...passed, status: "in_progress", conclusion: "" };
  const result = waiting({
    ...answers,
    "--workflow checks.yml": { inTurn: [[], [], [underway], [underway], [passed]] },
    "build-release-files-macos.yml/runs": { inTurn: [...Array(6).fill({ workflow_runs: [] }), { workflow_runs: [macRunOf()] }] },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(startedBy(result), ["checks.yml", "build-release-files-macos.yml"]);
});

test("a macOS job without a runner is asked for again, and no other queue is touched", () => {
  const waitingForMac = { jobs: [{ name: "job", status: "queued", labels: ["macos-15"], runner_name: "", created_at: "2026-12-29T04:00:00Z" }] };
  const underway = { status: "in_progress", conclusion: null, run_attempt: 1 };
  const cancelled = { ...underway, status: "completed", conclusion: "cancelled" };
  // A question about the run's jobs counts as one about the run, so the second answer goes to it. One look lists each kind of run twice.
  const inTurn = [underway, waitingForMac, cancelled, { ...underway, run_attempt: 2 }];
  const runsInTurn = Object.fromEntries([4, 5, 88].map((id) => [`actions/runs/${id}`, { inTurn }]));
  const asked = (over, later) => {
    const result = waiting({
      "/jobs?filter=latest": waitingForMac,
      ...answersAbout({ ...MAC_DONE, ...over }),
      ...runsInTurn,
      "run cancel": "",
      "run rerun": "",
      ...later,
    });
    assert.deepEqual(startedBy(result), [], "a second run was started beside the one asked for again");
    assert.equal(result.status, 0, result.stderr);
    return result.calls.filter((line) => /^run (?:cancel|rerun)/.test(line)).map((line) => line.split(" --repo")[0]);
  };
  const files = "build-release-files-macos.yml/runs";
  assert.deepEqual(asked({ macFiles: "" }, { [files]: { inTurn: [...Array(2).fill({ workflow_runs: [macRunOf(underway)] }), { workflow_runs: [macRunOf()] }] } }), ["run cancel 88", "run rerun 88 --failed"]);
  const rust = "--workflow windows-beta-check.yml";
  const passed = answersAbout(MAC_DONE);
  const goingFirst = (over) => ({ ...passed, [rust]: { inTurn: [...Array(2).fill(answersAbout({ ...MAC_DONE, ...over })[rust]), passed[rust]] }, ...runsInTurn });
  assert.deepEqual(asked({ macRust: "" }, goingFirst({ macRust: "" })), ["run cancel 5", "run rerun 5 --failed"]);
  assert.deepEqual(asked({ rust: "" }, goingFirst({ rust: "" })), [], "a run that needs no Mac was cancelled");
});

test("a run cancelled after its start, and a refusal by GitHub, end the wait with their names", () => {
  const cancelled = waiting(answersAbout({ ...MAC_DONE, checks: "cancelled" }));
  assert.equal(cancelled.status, 1);
  assert.match(cancelled.stderr, /checks\.yml was started on release\/v9\.8\.7, but no run of it counts[\s\S]*cancelled/);
  assert.deepEqual(startedBy(cancelled), ["checks.yml"]);
  const { "--workflow checks.yml": _refused, ...unknown } = answersAbout({});
  const refused = waiting(unknown);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /HTTP 404/);
});

test("the pull request's own red run stops the preparation, and an older red one of the same workflow does not", () => {
  const own = (id, conclusion, created_at) => ({ id, workflow_id: 5, name: "Checks", status: "completed", conclusion, created_at, html_url: `https://github.test/${id}` });
  const asked = (...runs) => command("prepare-release.mjs", PREPARE, { ...answersAbout(), "/actions/runs?event=pull_request": { workflow_runs: runs } });
  const red = asked(own(30, "failure", "2026-12-29T05:00:00Z"), own(29, "success", "2026-12-29T04:00:00Z"));
  assert.match(red.stderr, /Checks of the pull request concluded failure/);
  assert.deepEqual(startedBy(red), []);
  assert.equal(startedBy(asked(own(31, "success", "2026-12-29T06:00:00Z"), own(30, "failure", "2026-12-29T05:00:00Z"))).length, 2);
});

test("every red run is named at once, with what may still turn red before the repair is pushed", () => {
  const { stderr } = prepare({ checks: "failure", browser: "failure", rust: "" });
  assert.match(stderr, /gh run rerun 1 --failed[\s\S]*gh run rerun 2 --failed[\s\S]*push only when these have ended too[\s\S]*windows-beta-check\.yml/);
});

test("preparing waits for a second browser suite after a red one, and for a run that lost its runner", () => {
  const answers = answersAbout({ ...MAC_DONE, browser: "failure" });
  const [red] = answers["--workflow e2e.yml"];
  const suites = [red, { ...red, databaseId: 3, conclusion: "", status: "in_progress", createdAt: "2026-12-29T05:00:00Z" }];
  const again = command("prepare-release.mjs", PREPARE, { ...answers, "--workflow e2e.yml": suites });
  assert.deepEqual(startedBy(again), [], "a third suite was started beside the second");
  assert.match(again.stderr, /Browser suite: whole run is in_progress/);

  const lost = { "actions/runs/1/attempts/1/jobs": { jobs: [{ name: "macOS", conclusion: "cancelled", runner_name: "" }] } };
  const readAt = (updated_at) => command("prepare-release.mjs", PREPARE, { ...lost, ...answersAbout({ checks: "failure" }), "actions/runs/1": { id: 1, status: "completed", conclusion: "failure", run_attempt: 1, updated_at } });
  assert.match(readAt(new Date().toISOString()).stderr, /got no runner and is asked for again/);
  assert.match(readAt("2026-12-29T01:00:00Z").stderr, /concluded failure|failed/);
});

test("preparing names the command to type when GitHub refuses a start, and takes no silence for an absence", () => {
  const { "workflow run": _accepted, ...refusing } = answersAbout({ ...MAC_DONE, files: null });
  const refused = command("prepare-release.mjs", PREPARE, refusing);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /could not start build-release-files\.yml[\s\S]*gh workflow run build-release-files\.yml/);
  const { "--workflow checks.yml": _unanswered, ...silent } = answersAbout(MAC_DONE);
  const unread = command("prepare-release.mjs", PREPARE, silent);
  assert.equal(unread.status, 1);
  assert.deepEqual(startedBy(unread), []);
});

test("a run between two attempts is waited for like one that is going", () => {
  const run = runOf({ conclusion: "failure" });
  const chosen = (isRerunning) => chooseRun({ build: windowsAndLinux, runs: [run], repo, tree, sha: run.head_sha, laterChanges: () => [], artifactsOf: () => [], isRerunning });
  assert.deepEqual(chosen(() => true), { run: null, going: run });
  assert.deepEqual(chosen(() => false), { run: null, going: null });
});

test("preparing first asks what the release's admission would refuse, and starts nothing after a refusal", () => {
  const nothing = { checks: null, browser: null, rust: null, files: null };
  const passed = prepare(nothing).calls;
  const check = "download:release-facts:check";
  const askedAt = passed.indexOf(`pnpm ${check}`);
  assert.ok(askedAt > -1 && askedAt < passed.findIndex((line) => line.startsWith("workflow run")));
  const refused = prepare(nothing, {}, { STAND_IN_FAILS: check });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`pnpm ${check} failed`));
  assert.deepEqual(startedBy(refused), []);
  // The checks read this checkout, so another commit's files would answer for the branch.
  const elsewhere = prepare(nothing, {}, { STAND_IN_TREE: "d".repeat(40) });
  assert.equal(elsewhere.status, 1);
  assert.match(elsewhere.stderr, /this checkout holds tree d{12}/);
});
