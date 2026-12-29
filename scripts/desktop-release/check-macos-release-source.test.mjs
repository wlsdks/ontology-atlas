import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import "../lib/test-git/own-git-config.mjs";
const SCRIPT = resolve("scripts/desktop-release/check-macos-release-source.mjs");
const tag = "v1.2.3";
const annotatedSha = "c".repeat(40);

/**
 * A real history: main's first parents are `stable` (the newest published stable release), `older`,
 * a merge of `side`, and `head`; `inner` is a commit inside `side`, and `stray` one main never had.
 */
function makeHistory(root) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (file, text, message) => {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), text);
    git("add", file);
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Release");
  git("config", "user.email", "release@example.com");
  commit(".github/workflows/release-macos.yml", "name: Release Desktop\n", "chore: base");
  const stable = commit("src/app.ts", "1\n", "feat: the stable release");
  const older = commit("src/app.ts", "2\n", "feat: an older green commit");
  git("switch", "-q", "-c", "side");
  const inner = commit("src/side.ts", "half\n", "feat: a branch commit");
  const side = commit("src/side.ts", "side\n", "feat: the branch's head");
  git("switch", "-q", "main");
  git("merge", "-q", "--no-ff", "side", "-m", "chore: merge side");
  const beforeWorkflow = git("rev-parse", "HEAD");
  const head = commit(".github/workflows/release-macos.yml", "name: Release Desktop\non: push\n", "fix: change the release workflow");
  git("switch", "-q", "--detach", older);
  const stray = commit("src/stray.ts", "stray\n", "feat: never on main");
  git("switch", "-q", "main");
  return { git, stable, older, inner, side, beforeWorkflow, head, stray };
}

function writeFakeGh(root, scenario) {
  const binPath = join(root, "fake-gh.mjs");
  writeFileSync(
    binPath,
    `#!/usr/bin/env node
const scenario = ${JSON.stringify(scenario)};
const args = process.argv.slice(2);
const out = (value) => process.stdout.write(JSON.stringify(value));
const err = (value) => process.stderr.write(value);
const repo = "repos/wlsdks/ontology-atlas";
if (args[0] === "api" && args[1] === repo + "/releases/latest") {
  if (scenario.rejectMain) { err("pin mode must not read releases"); process.exit(2); }
  out({ tag_name: scenario.stableTag ?? "v1.2.2" });
  process.exit(0);
}
if (args[0] === "api" && args[1]?.startsWith(repo + "/git/ref/tags/")) {
  const name = args[1].slice((repo + "/git/ref/tags/").length);
  const object = scenario.refs[name];
  if (!object) { err("HTTP 404: Not Found"); process.exit(1); }
  out({ object });
  process.exit(0);
}
if (args[0] === "api" && args[1]?.startsWith(repo + "/git/tags/")) {
  const value = scenario.tagObjects?.[args[1].split("/").pop()];
  if (!value) { err("unknown tag object"); process.exit(2); }
  out({ object: value });
  process.exit(0);
}
err("unexpected gh call: " + args.join(" "));
process.exit(2);
`,
  );
  chmodSync(binPath, 0o755);
  return binPath;
}

/** Runs the script in a fresh history; `scenario(history)` names the tag refs GitHub answers. */
function withHistory(run) {
  const root = mkdtempSync(join(tmpdir(), "omo-release-source-"));
  try {
    const repo = join(root, "repo");
    mkdirSync(repo);
    const history = makeHistory(repo);
    const source = (scenario, args, env = {}) => spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, OATLAS_GH_BIN: writeFakeGh(root, scenario), GITHUB_OUTPUT: "", ...env },
    });
    run({ history, source, root });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const commitRef = (sha) => ({ type: "commit", sha });
const refsAt = (history, tagSha) => ({ [tag]: commitRef(tagSha), "v1.2.2": commitRef(history.stable) });
const admitArgs = (mainSha, name = tag) => ["--mode=admit", `--tag=${name}`, `--main-sha=${mainSha}`];

test("admit accepts a tag at the dispatched default-branch head and hands its commit and tree over", () => {
  withHistory(({ history, source, root }) => {
    const output = join(root, "github-output");
    writeFileSync(output, "");
    const result = source({ refs: refsAt(history, history.head) }, [...admitArgs(history.head), "--github-output"], { GITHUB_OUTPUT: output });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`${tag} resolves to ${history.head}.*admitted`));
    const written = readFileSync(output, "utf8");
    assert.match(written, new RegExp(`^release_sha=${history.head}$`, "m"));
    assert.match(written, /^release_tree=[0-9a-f]{40}$/m);
  });
});

test("admit accepts an older commit of main's first-parent history while main has moved on", () => {
  withHistory(({ history, source }) => {
    const result = source({ refs: refsAt(history, history.beforeWorkflow) }, admitArgs(history.beforeWorkflow));
    assert.equal(result.status, 0, result.stderr);
    // `older` is two first-parent commits behind, with the same workflows.
    const moved = source({ refs: refsAt(history, history.older) }, admitArgs(history.beforeWorkflow));
    assert.equal(moved.status, 0, moved.stderr);
  });
});

test("admit accepts the exact head of a branch main merged, which is what was prepared", () => {
  withHistory(({ history, source }) => {
    const result = source({ refs: refsAt(history, history.side) }, admitArgs(history.beforeWorkflow));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`the head of the branch the default branch merged in ${history.beforeWorkflow}`));
  });
});

test("admit refuses a commit main never had, one inside a merged branch, and a head merged only into that branch", () => {
  withHistory(({ history, source }) => {
    const { git } = history;
    git("switch", "-q", "-c", "outer", history.beforeWorkflow);
    git("commit", "-q", "--allow-empty", "-m", "chore: outer");
    git("merge", "-q", "--no-ff", history.stray, "-m", "chore: merge stray into outer");
    git("switch", "-q", "--detach", history.beforeWorkflow);
    git("merge", "-q", "--no-ff", "outer", "-m", "chore: merge outer");
    const main = git("rev-parse", "HEAD");
    for (const [sha, at] of [[history.stray, history.beforeWorkflow], [history.inner, history.beforeWorkflow], [history.stray, main]]) {
      const result = source({ refs: refsAt(history, sha) }, admitArgs(at));
      assert.equal(result.status, 1, sha);
      assert.match(result.stderr, /neither on the default branch's first-parent history .* nor the exact head of a branch it merged/);
      assert.match(result.stderr, /Tag the head of the merged version branch/);
    }
  });
});

test("admit refuses the third parent of an octopus merge", () => {
  withHistory(({ history, source }) => {
    const { git } = history;
    const tree = git("rev-parse", `${history.beforeWorkflow}^{tree}`);
    const octopus = git("commit-tree", tree, "-p", history.beforeWorkflow, "-p", history.side, "-p", history.stray, "-m", "chore: octopus");
    const result = source({ refs: refsAt(history, history.stray) }, admitArgs(octopus));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /nor the exact head of a branch it merged/);
  });
});

test("candidate asks what admit asks, of a commit whose tag does not exist yet", () => {
  withHistory(({ history, source }) => {
    const refs = { "v1.2.2": commitRef(history.stable) };
    const candidate = (sha, mainSha) => source({ refs }, ["--mode=candidate", `--tag=${tag}`, `--sha=${sha}`, `--main-sha=${mainSha}`]);
    const fits = candidate(history.side, history.beforeWorkflow);
    assert.equal(fits.status, 0, fits.stderr);
    assert.match(fits.stdout, /may name/);
    assert.doesNotMatch(fits.stdout, /admitted/);
    assert.match(candidate(history.inner, history.beforeWorkflow).stderr, /nor the exact head of a branch it merged/);
    assert.match(candidate(history.side, history.head).stderr, /holds other \.github\/workflows/);
    assert.match(candidate("", history.head).stderr, /--sha must be a full 40-character commit SHA/);
  });
});

test("admit refuses a tag whose workflows differ from the dispatched head's", () => {
  withHistory(({ history, source }) => {
    const result = source({ refs: refsAt(history, history.older) }, admitArgs(history.head));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /holds other \.github\/workflows than the default-branch head/);
  });
});

test("admit refuses a tag that does not contain the newest stable release", () => {
  withHistory(({ history, source }) => {
    const refs = { ...refsAt(history, history.older), "v1.2.4": commitRef(history.beforeWorkflow) };
    const result = source({ refs, stableTag: "v1.2.4" }, admitArgs(history.beforeWorkflow));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /does not contain the newest stable release v1\.2\.4/);
  });
});

test("admit refuses a version older than the newest stable release, even on a commit that contains it", () => {
  withHistory(({ history, source }) => {
    const refs = { ...refsAt(history, history.older), "v1.2.1": commitRef(history.older) };
    const result = source({ refs }, admitArgs(history.beforeWorkflow, "v1.2.1"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /v1\.2\.1 is an older version than the newest stable release v1\.2\.2/);
  });
});

test("publish refuses a draft once a newer stable release was published that it lacks or outranks", () => {
  withHistory(({ history, source }) => {
    const publish = (scenario) => source(scenario, ["--mode=publish", `--tag=${tag}`, `--sha=${history.older}`]);
    const still = publish({ refs: refsAt(history, history.older) });
    assert.equal(still.status, 0, still.stderr);
    assert.match(still.stdout, /still contains v1\.2\.2/);
    // A promotion published v1.3.0 at a later commit while this draft waited for its approval.
    const promoted = publish({ refs: { ...refsAt(history, history.older), "v1.3.0": commitRef(history.beforeWorkflow) }, stableTag: "v1.3.0" });
    assert.equal(promoted.status, 1);
    assert.match(promoted.stderr, /does not contain the newest stable release v1\.3\.0/);
    const outranked = publish({ refs: { ...refsAt(history, history.older), "v1.3.0": commitRef(history.stable) }, stableTag: "v1.3.0" });
    assert.equal(outranked.status, 1);
    assert.match(outranked.stderr, /older version than the newest stable release v1\.3\.0/);
  });
});

test("admit peels an annotated tag, and refuses a peel cycle", () => {
  withHistory(({ history, source }) => {
    const annotated = { ...refsAt(history, history.head), [tag]: { type: "tag", sha: annotatedSha } };
    const peeled = source({ refs: annotated, tagObjects: { [annotatedSha]: commitRef(history.head) } }, admitArgs(history.head));
    assert.equal(peeled.status, 0, peeled.stderr);
    const cycle = source({ refs: annotated, tagObjects: { [annotatedSha]: { type: "tag", sha: annotatedSha } } }, admitArgs(history.head));
    assert.equal(cycle.status, 1);
    assert.match(cycle.stderr, /cycle/);
  });
});

test("admit refuses a suffix other than -beta.N before asking GitHub, and accepts a beta", () => {
  withHistory(({ history, source }) => {
    for (const suffixed of ["v1.2.3-rc.1", "v1.2.3-beta.0", "v1.2.3-beta.1.2"]) {
      const result = source({ refs: {} }, admitArgs(history.head, suffixed));
      assert.equal(result.status, 1, suffixed);
      assert.match(result.stderr, /vMAJOR\.MINOR\.PATCH or vMAJOR\.MINOR\.PATCH-beta\.N/);
      assert.doesNotMatch(result.stderr, /unexpected gh call/);
    }
    const beta = source({ refs: { ...refsAt(history, history.head), "v1.2.3-beta.1": commitRef(history.head) } }, admitArgs(history.head, "v1.2.3-beta.1"));
    assert.equal(beta.status, 0, beta.stderr);
  });
});

test("pin accepts the admitted tag without reading main or releases, and fails when the tag moved", () => {
  withHistory(({ history, source }) => {
    const pinned = source({ refs: refsAt(history, history.older), rejectMain: true }, ["--mode=pin", `--tag=${tag}`, `--sha=${history.older}`]);
    assert.equal(pinned.status, 0, pinned.stderr);
    assert.match(pinned.stdout, /remains pinned/);
    const moved = source({ refs: refsAt(history, history.head), rejectMain: true }, ["--mode=pin", `--tag=${tag}`, `--sha=${history.older}`]);
    assert.equal(moved.status, 1);
    assert.match(moved.stderr, /tag changed after admission/);
  });
});

test("arguments can come from RELEASE_TAG and GITHUB_SHA", () => {
  withHistory(({ history, source }) => {
    const result = source({ refs: refsAt(history, history.head) }, ["--mode=admit"], { RELEASE_TAG: tag, GITHUB_SHA: history.head });
    assert.equal(result.status, 0, result.stderr);
  });
});

test("help explains admit and pin trust boundaries", () => {
  const stdout = execFileSync(process.execPath, [SCRIPT, "--help"], { encoding: "utf8" });
  assert.match(stdout, /--mode=admit/);
  assert.match(stdout, /annotated/);
  assert.match(stdout, /first-parent history/);
  assert.match(stdout, /main may advance/);
});
