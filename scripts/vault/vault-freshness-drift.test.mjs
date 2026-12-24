import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../lib/test-git/own-git-config.mjs";
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");
const SCRIPT = join(__dirname, "vault-freshness-drift.mjs");

function run(args, options = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    ...options,
  });
}

/**
 * Builds a one-node vault that names `src/features/auth/` as its implementation.
 * No git needed: `--changed-files` takes a file list directly.
 */
function makeVaultFixture() {
  const directory = mkdtempSync(join(tmpdir(), "ontology-atlas-freshness-args-"));
  mkdirSync(join(directory, "docs/ontology/capabilities"), { recursive: true });
  writeFileSync(
    join(directory, "docs/ontology/capabilities/auth.md"),
    "---\nslug: capabilities/auth\nkind: capability\ntitle: Auth\nelements: [src/features/auth/]\n---\n\n# Auth\n",
  );
  return directory;
}

describe("vault-freshness-drift script arguments", () => {
  it("prints help without requiring --base/--changed-files", () => {
    const result = run(["--help"], { cwd: ROOT });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Usage: node scripts\/vault\/vault-freshness-drift\.mjs/);
    assert.equal(result.stderr, "");
  });

  it("rejects unknown options before touching git or the vault", () => {
    const result = run(["--wat"], { cwd: ROOT });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Unknown option: --wat/);
  });

  it("requires either --base or --changed-files", () => {
    const result = run([], { cwd: ROOT });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Either --base <ref> or --changed-files <list> is required\./);
  });

  // Asserts against a fixture, not the live vault, so adding a node there cannot flip the result.
  it("--changed-files dry-run mode reports 0 drift with no vault matches", () => {
    const directory = makeVaultFixture();
    try {
      const result = run(["--changed-files", "README.md", "--repo", directory, "--json"], {
        cwd: ROOT,
      });
      assert.equal(result.status, 0, result.stderr);
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.hasDrift, false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("flags the files it should on the same fixture, so the detector does not always report 0", () => {
    const directory = makeVaultFixture();
    try {
      const result = run(
        ["--changed-files", "src/features/auth/token.ts", "--repo", directory, "--json"],
        { cwd: ROOT },
      );
      assert.equal(result.status, 0, result.stderr);
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.hasDrift, true);
      assert.deepEqual(
        payload.staleNodes.map((node) => node.slug),
        ["capabilities/auth"],
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("--repo pointing at a missing directory fails before scanning", () => {
    const result = run(["--changed-files", "a.ts", "--repo", "/no/such/repo-dir"], { cwd: ROOT });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Repo path does not exist:/);
  });

  it("a missing vault directory is treated as 'nothing to check', not an error", () => {
    const result = run(
      ["--changed-files", "a.ts", "--vault", "no-such-vault-dir", "--json"],
      { cwd: ROOT },
    );
    assert.equal(result.status, 0);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.hasDrift, false);
    assert.equal(payload.matchedTotal, 0);
  });
});

describe("vault-freshness-drift end-to-end (real git repo + vault fixture)", () => {
  it("flags a capability whose source changed without its .md, then clears after the .md is also staged", () => {
    const directory = mkdtempSync(join(tmpdir(), "ontology-atlas-freshness-e2e-"));
    try {
      const git = (args) => execFileSync("git", args, { cwd: directory, encoding: "utf8" });
      git(["init", "-q"]);
      git(["config", "user.email", "test@example.com"]);
      git(["config", "user.name", "Test"]);

      mkdirSync(join(directory, "docs/ontology/capabilities"), { recursive: true });
      mkdirSync(join(directory, "src/features/auth"), { recursive: true });
      writeFileSync(
        join(directory, "docs/ontology/capabilities/auth.md"),
        "---\nslug: capabilities/auth\nkind: capability\ntitle: Auth\nelements: [src/features/auth/]\n---\n\n# Auth\n",
      );
      writeFileSync(join(directory, "src/features/auth/token.ts"), "export const token = 1;\n");
      git(["add", "."]);
      git(["commit", "-q", "-m", "base"]);
      const base = git(["rev-parse", "HEAD"]).trim();

      // Change the source file only — the vault .md is untouched.
      writeFileSync(join(directory, "src/features/auth/token.ts"), "export const token = 2;\n");
      git(["add", "."]);
      git(["commit", "-q", "-m", "change token only"]);
      const headDriftOnly = git(["rev-parse", "HEAD"]).trim();

      const drifted = run(["--base", base, "--head", headDriftOnly, "--json"], { cwd: directory });
      assert.equal(drifted.status, 0, drifted.stderr);
      const driftedPayload = JSON.parse(drifted.stdout);
      assert.equal(driftedPayload.hasDrift, true);
      assert.equal(driftedPayload.staleNodes.length, 1);
      assert.equal(driftedPayload.staleNodes[0].slug, "capabilities/auth");
      // CI's run leaves one notice, which names the file to edit as it stands in the repository.
      const onGitHub = run(["--base", base, "--head", headDriftOnly], { cwd: directory, env: { ...process.env, GITHUB_ACTIONS: "true" } });
      assert.equal(onGitHub.status, 0, onGitHub.stderr);
      assert.match(onGitHub.stdout, /^::notice title=1 vault node\(s\) may go stale::docs\/ontology\/capabilities\/auth\.md \(src\/features\/auth\/token\.ts\)$/m);

      writeFileSync(
        join(directory, "docs/ontology/capabilities/auth.md"),
        "---\nslug: capabilities/auth\nkind: capability\ntitle: Auth\nelements: [src/features/auth/]\n---\n\n# Auth\n\nUpdated.\n",
      );
      git(["add", "."]);
      git(["commit", "-q", "-m", "update token + vault doc"]);
      const headBothUpdated = git(["rev-parse", "HEAD"]).trim();

      const fresh = run(["--base", base, "--head", headBothUpdated, "--json"], { cwd: directory });
      assert.equal(fresh.status, 0, fresh.stderr);
      const freshPayload = JSON.parse(fresh.stdout);
      assert.equal(freshPayload.hasDrift, false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
