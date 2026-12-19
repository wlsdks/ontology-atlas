import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { chooseRun } from "./find-release-files.mjs";
import { RELEASE_FILES_WORKFLOW_PATH as FILES_WORKFLOW_PATH } from "../../lib/release-workflows.mjs";
import { attestationArgs, expectedReleaseFiles, sha256Of } from "./release-files.mjs";
import { judgeReleaseFiles, takenOutputs } from "./take-release-files.mjs";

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
const mergeOnly = { status: "ahead", total_commits: 1, commits: [{ sha, parents: [{}, {}] }] };

/** What `gh attestation verify --format json` answers for a file this run built. */
function attestationFor(file, over = {}) {
  return [{
    verificationResult: {
      signature: {
        certificate: {
          runInvocationURI: `https://github.com/${repo}/actions/runs/${over.run ?? 77}/attempts/1`,
          buildTrigger: over.trigger ?? "workflow_dispatch",
        },
      },
      statement: { subject: [{ name: over.name ?? path.basename(file), digest: { sha256: over.sha256 ?? sha256Of(file) } }] },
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
    repo, sha, tree, runId: "77", thisRun: "500", version, dir, run: runOf(), compare: () => mergeOnly, verify: (file) => attestationFor(file), ...over,
  });

test("files one dispatched run built from the release's tree are taken, with the digests the signing jobs check", () => {
  withFiles((dir) => {
    const { problems, digests } = judge(dir);
    assert.deepEqual(problems, []);
    assert.equal(Object.keys(digests).length, 10);
    const outputs = takenOutputs(digests, version);
    assert.match(outputs, new RegExp(`^macos_sha256=${sha256Of(path.join(dir, "release-files-macos/macos-unsigned.tar"))}$`, "m"));
    assert.equal(outputs.match(/^[0-9a-f]{64} {2}ontology-atlas/gm).length, 3);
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
  "another tree": [{ run: runOf({ head_commit: { tree_id: "d".repeat(40) } }) }, /it built tree d{40}, not c{40}/],
  "another workflow": [{ run: runOf({ path: ".github/workflows/windows-beta-check.yml" }) }, /it ran \.github\/workflows\/windows-beta-check\.yml/],
  "a pull request's run": [{ run: runOf({ event: "pull_request" }) }, /started by pull_request/],
  "a fork's run": [{ run: runOf({ head_repository: { full_name: "someone/ontology-atlas" } }) }, /its source is someone\/ontology-atlas/],
  "a failed run": [{ run: runOf({ conclusion: "failure" }) }, /it is failure, not a success/],
  "an answer about another run": [{ run: runOf({ id: 78 }) }, /answered about run 78, not 77/],
  "a commit outside the release's history": [{ compare: () => ({ status: "diverged" }) }, /does not contain the built commit \(diverged\)/],
  "a change after the built commit": [
    { compare: () => ({ status: "ahead", total_commits: 1, commits: [{ sha: "e".repeat(40), parents: [{}] }] }) },
    /no merge came after the built one: e{12}/,
  ],
  "commits GitHub did not list": [{ compare: () => ({ ...mergeOnly, total_commits: 300 }) }, /could not all be read/],
  "no attestation": [{ verify: () => [] }, /macos-unsigned\.tar: no verified attestation/],
  "an attestation gh refused": [
    { verify: () => { throw new Error("gh attestation verify failed: HTTP 404"); } },
    /macos-unsigned\.tar: gh attestation verify failed: HTTP 404/,
  ],
  "an attestation from another run": [{ verify: (file) => attestationFor(file, { run: 770 }) }, /attested by https:\S+\/runs\/770\//],
  "an attestation from a push run": [{ verify: (file) => attestationFor(file, { trigger: "push" }) }, /its run was started by push/],
  "two files swapped under attested bytes": [{ verify: (file) => attestationFor(file, { name: "other" }) }, /attested under another name/],
  "a digest other than the file's": [{ verify: (file) => attestationFor(file, { sha256: "0".repeat(64) }) }, /attested under another name/],
};
for (const [name, [over, reason]] of Object.entries(PLANTED)) {
  test(`refuses ${name}`, () => {
    withFiles((dir) => assert.match(judge(dir, over).problems.join("\n"), reason));
  });
}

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
    chooseRun({ runs, repo, tree, sha, compare: () => mergeOnly, artifactsOf: () => Object.keys(expected), log: (line) => said.push(line), ...over });
  const older = runOf({ id: 1, created_at: "2026-12-18T10:00:00Z" });
  assert.equal(ask([older, runOf()]).run.id, 77);
  assert.equal(ask([older, runOf({ conclusion: "failure" })]).run.id, 1);
  assert.equal(ask([runOf({ head_commit: { tree_id: "d".repeat(40) } })]).run, null);
  assert.equal(ask([runOf()], { artifactsOf: () => ["release-files-macos"] }).run, null);
  assert.match(said.join("\n"), /run 77 is not taken: it is failure[\s\S]*no longer keeps release-files-linux/);
  const going = ask([runOf({ status: "in_progress", conclusion: null })]);
  assert.equal(going.run, null);
  assert.equal(going.going.id, 77);
  // Waiting on a run that could never be taken would only lose the time.
  assert.equal(ask([runOf({ status: "queued", conclusion: null, head_repository: { full_name: "someone/x" } })]).going, null);
});

/** Runs one of the folder's commands against a `gh` that answers from `answers`, keyed by a part of its arguments. */
function command(script, args, answers) {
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
  const output = path.join(dir, "output");
  const result = spawnSync(process.execPath, [path.join(here, script), ...args], {
    encoding: "utf8",
    env: { ...process.env, OATLAS_GH_BIN: gh, GITHUB_OUTPUT: output },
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

test("preparing starts every run the branch's tree lacks, the release files first", () => {
  const head = { sha: built, commit: { tree: { sha: tree } } };
  const answers = { "commits/release%2Fv9.8.7": head, "compare/main...": { behind_by: 0 }, "run list": [], "/runs?event": { workflow_runs: [] }, "workflow run": "" };
  const started = command("prepare-release.mjs", ["--", "--ref=release/v9.8.7"], answers);
  assert.equal(started.status, 0, started.stderr);
  assert.deepEqual(
    started.calls.filter((line) => line.startsWith("workflow run")).map((line) => line.split(" ")[2]),
    ["build-release-files.yml", "checks.yml", "windows-beta-check.yml", "linux-check.yml", "e2e.yml"],
  );
  const going = command("prepare-release.mjs", ["--ref=release/v9.8.7"], {
    "build-release-files.yml/runs": { workflow_runs: [runOf({ status: "in_progress", conclusion: null })] },
    ...answers,
  });
  assert.match(going.stdout, /not starting build-release-files\.yml on release\/v9\.8\.7: run 77 is building this tree/);
  assert.ok(!going.calls.some((line) => line.startsWith("workflow run build-release-files.yml")));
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
