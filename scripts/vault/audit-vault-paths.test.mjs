import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");
const SCRIPT = join(__dirname, "audit-vault-paths.mjs");

describe("audit-vault-paths script arguments", () => {
  it("prints help without treating --help as a vault folder", () => {
    const result = spawnSync(process.execPath, [SCRIPT, "--help"], {
      cwd: ROOT,
      encoding: "utf8",
    });

    assert.equal(result.status, 0);
    assert.match(result.stdout, /Usage: node scripts\/vault\/audit-vault-paths\.mjs \[vaultDir\] \[repoDir\]/);
    assert.match(result.stdout, /-h, --help/);
    assert.equal(result.stderr, "");
  });

  // A vault of two paths, one of them gone: `pnpm vault:audit` judges the real one.
  it("accepts pnpm separator before explicit vault and repo arguments", () => {
    const directory = mkdtempSync(join(tmpdir(), "ontology-atlas-audit-vault-separator-"));
    const audit = () => spawnSync(process.execPath, [SCRIPT, "--", join(directory, "vault"), directory], { cwd: ROOT, encoding: "utf8" });
    const capability = (name, path) =>
      writeFileSync(join(directory, "vault", `${name}.md`), `---\nkind: capability\ntitle: ${name}\npath: ${path}\n---\n`);
    try {
      mkdirSync(join(directory, "vault"));
      writeFileSync(join(directory, "kept.ts"), "");
      capability("kept", "kept.ts");

      const result = audit();
      // The script's stderr names the fix when it cannot run (for example `pnpm mcp:build-binary`).
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /1 nodes · 1 paths checked · .*drift 0/);
      assert.equal(result.stderr, "");

      capability("moved", "gone.ts");
      const drifted = audit();
      assert.equal(drifted.status, 1, drifted.stdout);
      assert.match(drifted.stdout, /gone\.ts/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rejects unknown options and missing paths before scanning", () => {
    const unknown = spawnSync(process.execPath, [SCRIPT, "--wat"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /Unknown option: --wat/);
    assert.doesNotMatch(unknown.stderr, /at async|at Object/);

    const missing = spawnSync(process.execPath, [SCRIPT, "--", "./not-a-vault"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.equal(missing.status, 2);
    assert.equal(missing.stdout, "");
    assert.match(missing.stderr, /Vault path does not exist:/);
    assert.doesNotMatch(missing.stderr, /at async|at Object/);
  });

  it("rejects non-directory vault and repo paths before scanning", () => {
    const directory = mkdtempSync(join(tmpdir(), "ontology-atlas-audit-vault-"));
    const file = join(directory, "not-a-dir.md");

    try {
      writeFileSync(file, "not a directory\n");

      const vaultFile = spawnSync(process.execPath, [SCRIPT, file, "."], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(vaultFile.status, 2);
      assert.equal(vaultFile.stdout, "");
      assert.match(vaultFile.stderr, /Vault path is not a directory:/);
      assert.doesNotMatch(vaultFile.stderr, /at async|at Object|drift/);

      const repoFile = spawnSync(process.execPath, [SCRIPT, "docs/ontology", file], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(repoFile.status, 2);
      assert.equal(repoFile.stdout, "");
      assert.match(repoFile.stderr, /Repo path is not a directory:/);
      assert.doesNotMatch(repoFile.stderr, /at async|at Object|drift/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("does not audit a capability filed under sources/, which is a raw source", () => {
    const directory = mkdtempSync(join(tmpdir(), "ontology-atlas-audit-vault-sources-"));
    try {
      mkdirSync(join(directory, "sources"));
      writeFileSync(
        join(directory, "sources", "capability.md"),
        "---\nkind: capability\ntitle: Filed as a source\npath: src/missing.ts\n---\n",
      );
      const result = spawnSync(process.execPath, [SCRIPT, directory, directory], { cwd: ROOT, encoding: "utf8" });
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
      assert.match(result.stdout, /0 nodes/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
