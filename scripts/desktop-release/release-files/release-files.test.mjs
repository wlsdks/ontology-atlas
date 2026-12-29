import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { systemsByHand } from "../../ci/rust-impact.mjs";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";

import { JOBS_OF_SYSTEM, PORTABLE_JOB } from "../../desktop/whole-rust-run.mjs";
import { chooseRun, waitForRun } from "./find-release-files.mjs";
import { RELEASE_FILES_WORKFLOW_PATH as FILES_WORKFLOW_PATH } from "../../lib/release-workflows.mjs";
import { attestationArgs, boundSubjects, digestReports, expectedReleaseFiles, ghJson, sha256Of } from "./release-files.mjs";
import { judgeReleaseFiles, refusalAdvice, takenOutputs } from "./take-release-files.mjs";

const repo = "wlsdks/ontology-atlas";
const version = "9.8.7";
const sha = "a".repeat(40);
const built = "b".repeat(40);
const tree = "c".repeat(40);
const expected = expectedReleaseFiles(version);
const here = path.dirname(fileURLToPath(import.meta.url));

/** A run of the GitHub API that may supply the release. */
const runOf = (over = {}) => ({
  id: 77,
  path: FILES_WORKFLOW_PATH,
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
const mergeOnly = { status: "ahead", total_commits: 1, commits: [{ sha, parents: [{}, {}] }], files: [] };

/** What `gh attestation verify --format json` answers for a file this run built: one statement about all of them. */
function attestationFor(file, over = {}) {
  const dir = path.dirname(path.dirname(file));
  const subject = Object.entries(expected).flatMap(([artifact, names]) =>
    names.map((name) => ({ name, digest: { sha256: name === path.basename(file) && over.sha256 ? over.sha256 : sha256Of(path.join(dir, artifact, name)) } })));
  return [{
    verificationResult: {
      signature: {
        certificate: {
          runInvocationURI: `https://github.com/${repo}/actions/runs/${over.run ?? 77}/attempts/1`,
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
    for (const [artifact, names] of Object.entries(expected)) {
      mkdirSync(path.join(dir, artifact));
      for (const name of names) writeFileSync(path.join(dir, artifact, name), `bytes of ${name}`);
    }
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const judge = (dir, over = {}) =>
  judgeReleaseFiles({
    repo, sha, tree, runId: "77", thisRun: "500", version, dir, run: runOf(), laterChanges: () => [], verify: (file) => attestationFor(file), ...over,
  });

test("files one dispatched run built from the release's tree are taken, with the digests the signing jobs check", () => {
  withFiles((dir) => {
    const { problems, digests } = judge(dir);
    assert.deepEqual(problems, []);
    assert.equal(Object.keys(digests).length, 10);
    const outputs = takenOutputs(digests, version, tree);
    assert.match(outputs, new RegExp(`^built_tree=${tree}$`, "m"));
    assert.match(outputs, new RegExp(`^macos_sha256=${sha256Of(path.join(dir, "release-files-macos/macos-unsigned.tar"))}$`, "m"));
    // Every file leaves under some output, or the job that downloads it has nothing to compare it with.
    const reported = [...outputs.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map(([, sha256, name]) => [name, sha256]);
    assert.deepEqual({ ...Object.fromEntries(reported), "macos-unsigned.tar": digests["macos-unsigned.tar"] }, digests);
    assert.equal(reported.length, Object.keys(digests).length - 1);
  });
});

test("the staging job refuses a file that changed after it was verified or signed", () => {
  withFiles((dir) => {
    const { jobs } = parse(readFileSync(".github/workflows/release-macos.yml", "utf8"));
    const run = (script, cwd, env) => spawnSync("bash", ["-euo", "pipefail", "-c", script], { cwd, env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
    const taken = takenOutputs(judge(dir).digests, version, tree);
    // What the two signing jobs upload; each reports its digests with its own step.
    const signed = { "sign-macos": "signed/release-upload", "sign-macos-mcp-program": "signed/mcp-program" };
    const macosFiles = [`ontology-atlas_${version}_aarch64.dmg`, `ontology-atlas_${version}_aarch64.dmg.sha256`, `ontology-atlas_${version}_aarch64.app.tar.gz`, `ontology-atlas_${version}_aarch64.app.tar.gz.sig`, `Ontology-Atlas-${version}-aarch64.dSYM.zip`];
    for (const folder of Object.values(signed)) mkdirSync(path.join(dir, folder), { recursive: true });
    for (const name of macosFiles) writeFileSync(path.join(dir, signed["sign-macos"], name), `signed bytes of ${name}`);
    writeFileSync(path.join(dir, signed["sign-macos-mcp-program"], "ontology-atlas-mcp-x86_64-apple-darwin"), "signed program");
    /** The output `name` of `job` as a later job reads it: from the step that wrote it, not from the artifact. */
    const outputOf = (job, name) => {
      const [, step, output] = /^\$\{\{ steps\.(\w+)\.outputs\.(\w+) \}\}$/.exec(jobs[job].outputs[name]);
      let written = taken;
      if (job !== "take-release-files") {
        const file = path.join(dir, `${job}-output`);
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
      "release-assets/ontology-atlas-macos-aarch64": [signed["sign-macos"]],
      "release-assets/windows": ["release-files-windows"],
      ".tmp/mcp-programs/macos-x64": [signed["sign-macos-mcp-program"]],
      ".tmp/mcp-programs/windows": ["release-files-mcp-windows-x64"],
      ".tmp/mcp-programs/linux": ["release-files-mcp-linux-x64", "release-files-mcp-linux-arm64"],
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

test("the release's own run supplies its files while it is still going", () => {
  withFiles((dir) => {
    const own = runOf({ path: ".github/workflows/release-macos.yml", status: "in_progress", conclusion: null, head_sha: sha });
    assert.deepEqual(judge(dir, { thisRun: "77", run: own }).problems, []);
    // The same answer about any other run is refused.
    assert.match(judge(dir, { run: own }).problems.join("\n"), /it ran \.github\/workflows\/release-macos\.yml[\s\S]*in_progress, not a success/);
  });
});

/** Each planted mismatch, and the words its refusal must name it with. */
const PLANTED = {
  "its own run of another tree": [
    { thisRun: "77", run: runOf({ path: ".github/workflows/release-macos.yml", head_commit: { tree_id: "d".repeat(40) } }) },
    /it built tree d{40}, not c{40}/,
  ],
  "another workflow": [{ run: runOf({ path: ".github/workflows/windows-beta-check.yml" }) }, /it ran \.github\/workflows\/windows-beta-check\.yml/],
  "a pull request's run": [{ run: runOf({ event: "pull_request" }) }, /started by pull_request/],
  "a fork's run": [{ run: runOf({ head_repository: { full_name: "someone/ontology-atlas" } }) }, /its source is someone\/ontology-atlas/],
  "a failed run": [{ run: runOf({ conclusion: "failure" }) }, /it is failure, not a success/],
  "an answer about another run": [{ run: runOf({ id: 78 }) }, /answered about run 78, not 77/],
  "a later change that ships": [{ laterChanges: () => ["commit eeeeeeeeeeee changed src/app.ts"] }, /commit e{12} changed src\/app\.ts/],
  "no attestation": [{ verify: () => [] }, /macos-unsigned\.tar: no verified attestation/],
  "an attestation gh refused": [
    { verify: () => { throw new Error("gh attestation verify failed: HTTP 404"); } },
    /macos-unsigned\.tar: gh attestation verify failed: HTTP 404/,
  ],
  "an attestation from another run": [{ verify: (file) => attestationFor(file, { run: 770 }) }, /attested by https:\S+\/runs\/770\//],
  "an attestation from a push run": [{ verify: (file) => attestationFor(file, { trigger: "push" }) }, /its run was started by push/],
  "a digest other than the file's": [{ verify: (file) => attestationFor(file, { sha256: "0".repeat(64) }) }, /attested with another digest/],
  "a name attested twice": [
    { verify: (file) => attestationFor(file, { subjects: (list) => [...list, { name: "macos-unsigned.tar", digest: { sha256: "0".repeat(64) } }] }) },
    /attestation subject not bound to the job that built it: macos-unsigned\.tar twice/,
  ],
  "a name no job builds": [
    { verify: (file) => attestationFor(file, { subjects: (list) => [...list, { name: "other.tar", digest: { sha256: "0".repeat(64) } }] }) },
    /attestation subject not bound to the job that built it: other\.tar/,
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

/** What GitHub's `needs` context says when every build job reported its own files. */
function needsOf(change = () => {}) {
  const needs = {};
  for (const { job, output, names } of digestReports(version)) {
    needs[job] ??= { result: "success", outputs: {} };
    needs[job].outputs[output] = names.map((name) => `${"1".repeat(64)}  ${name}`).join("\n");
  }
  needs["build-linux"].outputs.mcp_program_sha256 = "2".repeat(64);
  change(needs);
  return needs;
}

test("the ten names are attested once each, from the job that builds them", () => {
  const { problems, lines } = boundSubjects(needsOf(), version);
  assert.deepEqual(problems, []);
  assert.deepEqual(lines.map((line) => line.slice(66)).sort(), Object.values(expected).flat().sort());
  // Git for Windows marks a binary read with `*`.
  const marked = boundSubjects(needsOf((needs) => (needs["build-windows"].outputs.sha256sums = needs["build-windows"].outputs.sha256sums.replaceAll("  ", " *"))), version);
  assert.deepEqual(marked, { problems, lines });
});

const linux = expected["release-files-linux"];
/** Each planted report of a build job, and the words its refusal must name it with. */
const REPORTS = {
  "a name of another job": [(needs) => (needs["build-linux"].outputs.sha256sums += `\n${"3".repeat(64)}  macos-unsigned.tar`), /build-linux reported macos-unsigned\.tar/],
  "only a name of another job": [(needs) => (needs["build-linux"].outputs.sha256sums = `${"3".repeat(64)}  macos-unsigned.tar`), /build-linux reported macos-unsigned\.tar[\s\S]*build-linux did not report/],
  "a name twice": [(needs) => (needs["build-linux"].outputs.sha256sums += `\n${"3".repeat(64)}  ${linux[0]}`), /build-linux reported \S+ twice/],
  "a name missing": [(needs) => (needs["build-windows"].outputs.sha256sums = needs["build-windows"].outputs.sha256sums.split("\n").slice(1).join("\n")), /build-windows did not report/],
  "a line that is no digest": [(needs) => (needs["build-macos"].outputs.sha256sums = "macos-unsigned.tar"), /build-macos reported a line that is no digest/],
  "no report at all": [(needs) => delete needs["build-intel-mcp-program"], /build-intel-mcp-program did not report/],
};
for (const [name, [change, reason]] of Object.entries(REPORTS)) {
  test(`a build job's report is refused for ${name}`, () => {
    const { problems } = boundSubjects(needsOf(change), version);
    assert.match(problems.join("\n"), reason);
    assert.match(problems.join("\n"), /attestation subject not bound to the job that built it/);
  });
}

test("the binding command writes the checked lines, and nothing for a report it refuses", () => {
  const bind = (needs) => command("bind-release-digests.mjs", [], {}, { NEEDS: JSON.stringify(needs), RELEASE_FILES_VERSION: version });
  const bound = bind(needsOf());
  assert.equal(bound.status, 0, bound.stderr);
  assert.match(bound.output, /^subjects<<SUBJECTS\n(?:[0-9a-f]{64} {2}\S+\n){10}SUBJECTS\n$/);
  const refused = bind(needsOf(REPORTS["a name of another job"][0]));
  assert.deepEqual([refused.status, refused.output], [1, ""]);
});

test("refuses a missing file, an extra file and an unknown artifact before it verifies any", () => {
  const verify = () => assert.fail("verified a folder that is not the expected list");
  withFiles((dir) => {
    writeFileSync(path.join(dir, "release-files-macos", "extra.dylib"), "x");
    assert.match(judge(dir, { verify }).problems.join("\n"), /release-files-macos holds extra\.dylib, macos-unsigned\.tar/);
  });
  withFiles((dir) => {
    rmSync(path.join(dir, "release-files-windows"), { recursive: true });
    mkdirSync(path.join(dir, "release-files-more"));
    assert.match(judge(dir, { verify }).problems.join("\n"), /release-files-windows holds nothing[\s\S]*unknown artifacts: release-files-more/);
  });
});

test("gh is asked for this workflow at the built commit, as source and as signer, on a GitHub-hosted runner", () => {
  const line = attestationArgs({ file: "f", repo, commit: built }).join(" ");
  assert.equal(
    line,
    `attestation verify f --repo ${repo} --signer-workflow ${repo}/${FILES_WORKFLOW_PATH} --source-digest ${built} --signer-digest ${built} --deny-self-hosted-runners --format json`,
  );
});

test("the newest finished run of the tree is found, and each unfit one is passed over with its reason", () => {
  const said = [];
  const ask = (runs, over = {}) =>
    chooseRun({ runs, repo, tree, sha, laterChanges: () => [], artifactsOf: () => Object.keys(expected), log: (line) => said.push(line), ...over });
  const older = runOf({ id: 1, created_at: "2026-12-18T10:00:00Z" });
  assert.equal(ask([older, runOf()]).run.id, 77);
  assert.equal(ask([older, runOf({ conclusion: "failure" })]).run.id, 1);
  const otherTree = runOf({ id: 2, created_at: "2026-12-20T10:00:00Z", head_commit: { tree_id: "d".repeat(40) } });
  assert.equal(ask([otherTree]).run.id, 2);
  assert.equal(ask([otherTree, runOf()]).run.id, 77, "a run of the exact tree comes before a newer one of another");
  assert.equal(ask([otherTree], { laterChanges: () => ["commit e changed src/app.ts"] }).run, null);
  assert.equal(ask([{ ...otherTree, status: "in_progress", conclusion: null }], { laterChanges: () => ["commit e changed src/app.ts"] }).going, null);
  assert.equal(ask([runOf()], { artifactsOf: () => ["release-files-macos"] }).run, null);
  assert.match(said.join("\n"), /run 77 is not taken: it is failure[\s\S]*no longer keeps release-files-linux/);
  const going = ask([runOf({ status: "in_progress", conclusion: null })]);
  assert.equal(going.run, null);
  assert.equal(going.going.id, 77);
  // Waiting on a run that could never be taken would only lose the time.
  assert.equal(ask([runOf({ status: "queued", conclusion: null, head_repository: { full_name: "someone/x" } })]).going, null);
});

/** Plays `waitForRun` on a clock that only its pauses move, over the answers GitHub gives one after another. */
async function waited(answers, waitMinutes) {
  let time = 0;
  const said = [];
  const left = [...answers];
  const run = await waitForRun({
    look: () => {
      const answer = left.length > 1 ? left.shift() : left[0];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    waitMs: waitMinutes * 60_000,
    now: () => time,
    pause: async (ms) => void (time += ms),
    log: (line) => said.push(line),
  });
  return { run, minutes: time / 60_000, said: said.join("\n") };
}
const unanswered = () => Object.assign(new Error("gh api failed: HTTP 502: Server Error"), { unanswered: true });

test("one unanswered look does not abandon a run that is nearly finished", async () => {
  const going = { run: null, going: runOf({ status: "in_progress" }) };
  const { run, said } = await waited([going, unanswered(), unanswered(), going, { run: runOf(), going: null }], 50);
  assert.equal(run.id, 77);
  assert.match(said, /HTTP 502[\s\S]*asking again/);
});

test("an outage is waited out to the deadline, and a definite refusal is not", async () => {
  const outage = await waited([unanswered()], 50);
  assert.deepEqual([outage.run, outage.minutes], [null, 50]);
  assert.equal((await waited([unanswered(), { run: runOf(), going: null }], 50)).run.id, 77);
  const refused = await waited([new Error("gh api failed: HTTP 404: Not Found")], 50);
  assert.deepEqual([refused.run, refused.minutes], [null, 0]);
  const none = await waited([{ run: null, going: null }], 50);
  assert.deepEqual([none.run, none.minutes], [null, 0]);
});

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
    assert.match(refusalAdvice({ unanswered: true, runId: "77", thisRun: "500" }), /rerun this job/i);
    const both = judge(dir, { verify: (file) => { if (file.endsWith(".deb")) throw unanswered(); return attestationFor(file, { run: 770 }); } });
    assert.equal(both.unanswered, false);
    assert.match(refusalAdvice({ unanswered: false, runId: "77", thisRun: "500" }), /delete run 77/);
    assert.doesNotMatch(refusalAdvice({ unanswered: false, runId: "500", thisRun: "500" }), /delete/);
  });
});

/** Runs one of the folder's commands against a `gh` that answers from `answers`, keyed by a part of its arguments, with stand-ins for `git` and `pnpm` first on PATH. */
function command(script, args, answers, env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "release-files-cli-"));
  const gh = path.join(dir, "gh");
  const calls = path.join(dir, "calls");
  writeFileSync(calls, "");
  writeFileSync(gh, `#!/usr/bin/env node
const line = process.argv.slice(2).join(" ");
require("node:fs").appendFileSync(${JSON.stringify(calls)}, line + "\\n");
for (const [part, answer] of ${JSON.stringify(Object.entries(answers))}) {
  if (line.includes(part)) { process.stdout.write(JSON.stringify(answer)); process.exit(0); }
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

test("the finding command answers with a run, and with nothing when GitHub cannot be read", () => {
  const args = [`--sha=${sha}`, `--tree=${tree}`];
  const found = command("find-release-files.mjs", args, {
    "/artifacts": { artifacts: Object.keys(expected).map((name) => ({ name, expired: false })) },
    "build-release-files.yml/runs": { workflow_runs: [runOf()] },
    "/compare/": mergeOnly,
  });
  assert.equal(found.output, "run=77\n", found.stderr);
  const unread = command("find-release-files.mjs", args, {});
  assert.equal(unread.status, 0);
  assert.equal(unread.output, "run=\n");
  assert.match(unread.stderr, /this release builds its files/);
});

test("the taking command exits 1 and reports no digest when no attestation answers", () => {
  withFiles((dir) => {
    const args = [`--sha=${sha}`, `--tree=${tree}`, "--run=77", `--dir=${dir}`, `--version=${version}`];
    const refused = command("take-release-files.mjs", args, { "actions/runs/77": runOf(), "/compare/": mergeOnly });
    assert.equal(refused.status, 1);
    assert.equal(refused.output, "");
    assert.match(refused.stderr, /these files may not be released:[\s\S]*HTTP 404/);
  });
});

/** The whole Rust run while its macOS jobs wait, with those of the other systems as given. */
const rustJobs = (conclusion) => [PORTABLE_JOB, ...JOBS_OF_SYSTEM.windows, ...JOBS_OF_SYSTEM.linux].map((name) => ({ name, conclusion }));

/** `gh run list` as it answers for each workflow, with these conclusions; the Rust run is still going. */
const listed = (checks, browser, rust = "success") => {
  const row = (databaseId, displayTitle, conclusion) => [{ databaseId, displayTitle, conclusion, status: conclusion ? "completed" : "in_progress", createdAt: "2026-12-29T04:00:00Z", event: "workflow_dispatch" }];
  return { "--workflow checks.yml": row(1, "Checks: full set", checks), "--workflow e2e.yml": row(2, "Browser suite: whole run", browser), "--workflow windows-beta-check.yml": row(4, "Rust Checks", ""), "run view 4": { jobs: rustJobs(rust) }, "run list": [] };
};
const branch = { "commits/release%2Fv9.8.7": { sha: built, commit: { tree: { sha: tree } } }, "compare/main...": { behind_by: 0 }, "/runs?event": { workflow_runs: [] }, "workflow run": "" };
const startedBy = ({ calls }) => calls.filter((line) => line.startsWith("workflow run")).map((line) => line.split(" ")[2]);

test("preparing starts the checks the branch's tree lacks, and builds no app before all that needs no Mac is green", () => {
  const args = ["--", "--ref=release/v9.8.7", "--wait-minutes=0"];
  const first = command("prepare-release.mjs", args, { ...branch, "run list": [] });
  assert.deepEqual(startedBy(first), ["checks.yml", "windows-beta-check.yml", "e2e.yml"]);
  assert.equal(first.status, 1);
  assert.match(first.stderr, /build-release-files\.yml is not started on release\/v9\.8\.7/);
  // The version branch is no `main`, so its whole run has to be asked for, and `rust-impact.mjs` takes these words.
  const [rust] = first.calls.filter((line) => line.startsWith("workflow run windows-beta-check.yml"));
  assert.match(rust, / --ref release\/v9\.8\.7 -f systems=all$/);
  assert.equal(systemsByHand({ systems: "all", ref: "refs/heads/release/v9.8.7" }).length, 3);

  const green = command("prepare-release.mjs", args, { ...branch, ...listed("success", "success") });
  assert.equal(green.status, 0, green.stderr);
  assert.deepEqual(startedBy(green), ["build-release-files.yml"]);
  for (const [checks, browser, rust] of [["failure", "success"], ["success", "failure"], ["success", ""], ["success", "success", ""]]) {
    const held = command("prepare-release.mjs", args, { ...branch, ...listed(checks, browser, rust) });
    assert.equal(held.status, 1);
    assert.ok(!startedBy(held).includes("build-release-files.yml"), `an app was built with Checks ${checks} and the browser suite ${browser || "going"}`);
  }
  const going = command("prepare-release.mjs", args, { "build-release-files.yml/runs": { workflow_runs: [runOf({ status: "in_progress", conclusion: null })] }, ...branch, "run list": [] });
  assert.equal(going.status, 0, going.stderr);
  assert.match(going.stdout, /not starting build-release-files\.yml on release\/v9\.8\.7: run 77 is building what this branch ships/);
  assert.ok(!startedBy(going).includes("build-release-files.yml"));
});

test("preparing waits for a second browser suite after a red one, and for a run that lost its runner", () => {
  const args = ["--ref=release/v9.8.7", "--wait-minutes=0"];
  const green = listed("success", "failure");
  const suites = [...green["--workflow e2e.yml"], { ...green["--workflow e2e.yml"][0], databaseId: 3, conclusion: "", status: "in_progress", createdAt: "2026-12-29T05:00:00Z" }];
  const again = command("prepare-release.mjs", args, { ...branch, ...green, "--workflow e2e.yml": suites });
  assert.deepEqual(startedBy(again), [], "a third suite was started beside the second");
  assert.match(again.stdout, /not starting e2e\.yml[^\n]*still in_progress/);

  const lost = { "actions/runs/1/attempts/1/jobs": { jobs: [{ name: "macOS", conclusion: "cancelled", runner_name: "" }] } };
  const readAt = (updated_at) => command("prepare-release.mjs", args, {
    ...lost, "actions/runs/1": { id: 1, status: "completed", conclusion: "failure", run_attempt: 1, updated_at }, ...branch, ...listed("failure", "success"),
  });
  assert.match(readAt(new Date().toISOString()).stderr, /got no runner and is asked for again/);
  assert.match(readAt("2026-12-29T01:00:00Z").stderr, /concluded failure|failed/);
});

test("preparing fails when GitHub refuses to start the files", () => {
  const { "workflow run": _accepted, ...refusing } = branch;
  const refused = command("prepare-release.mjs", ["--ref=release/v9.8.7", "--wait-minutes=0"], { ...refusing, ...listed("success", "success") });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /the release has no files yet/);
  assert.doesNotMatch(refused.stdout, /land the branch/);
});

test("a run between two attempts is waited for like one that is going", () => {
  const run = runOf({ conclusion: "failure" });
  const chosen = (isRerunning) => chooseRun({ runs: [run], repo, tree, sha: run.head_sha, laterChanges: () => [], artifactsOf: () => [], isRerunning });
  assert.deepEqual(chosen(() => true), { run: null, going: run });
  assert.deepEqual(chosen(() => false), { run: null, going: null });
});

test("preparing first asks what the release's admission would refuse, and starts nothing after a refusal", () => {
  const answers = { "commits/release%2Fv9.8.7": { sha: built, commit: { tree: { sha: tree } } }, "compare/main...": { behind_by: 0 }, "run list": [], "/runs?event": { workflow_runs: [] }, "workflow run": "" };
  const prepare = (env) => command("prepare-release.mjs", ["--ref=release/v9.8.7", "--wait-minutes=0"], answers, env);
  const passed = prepare({}).calls;
  const firstStart = passed.findIndex((line) => line.startsWith("workflow run"));
  const check = "download:release-facts:check";
  const askedAt = passed.indexOf(`pnpm ${check}`);
  assert.ok(askedAt > -1 && askedAt < firstStart);
  const refused = prepare({ STAND_IN_FAILS: check });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`pnpm ${check} failed`));
  assert.ok(!refused.calls.some((line) => line.startsWith("workflow run")));
  // The checks read this checkout, so another commit's files would answer for the branch.
  const elsewhere = prepare({ STAND_IN_TREE: "d".repeat(40) });
  assert.equal(elsewhere.status, 1);
  assert.match(elsewhere.stderr, /this checkout holds tree d{12}/);
});

test("preparing refuses a branch that lacks commits of main", () => {
  const behind = command("prepare-release.mjs", ["--ref=release/v9.8.7"], {
    "commits/release%2Fv9.8.7": { sha: built, commit: { tree: { sha: tree } } },
    "compare/main...": { behind_by: 2 },
  });
  assert.equal(behind.status, 1);
  assert.match(behind.stderr, /lacks 2 commits of main/);
  assert.ok(!behind.calls.some((line) => line.startsWith("workflow run")));
});
