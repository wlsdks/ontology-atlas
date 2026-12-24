import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { readFolderFiles } from "./folder-files.mjs";
import { changeOpenFolder, resyncOpenFolder, serveOpenFolder, startOpenFolder } from "./open-folder-program.mjs";

/**
 * The client with a stand-in for the program, so this file needs no Rust build. The program's
 * answers are proved by `src-tauri/crates/site-data/tests/open_folder.rs`, its process and its
 * refusal when missing or stale by `source-text-program.test.mjs`.
 */

const MODULE = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "open-folder-program.mjs")).href;

test("each call reaches the program as its line, with bytes as base64 and a deletion as null", async () => {
  const asked = [];
  const ask = async (question) => {
    asked.push(question);
    return { ok: { openId: 4, messages: [] } };
  };
  await startOpenFolder([{ relativePath: "domains/a.md", mtimeMs: 7, content: "# A\n" }], ask);
  await changeOpenFolder(4, [{ relativePath: "domains/a.md", mtimeMs: 8, content: null }], ask);
  await resyncOpenFolder(4, ask);
  assert.deepEqual(asked, [
    { command: "open_vault_start", files: [{ relativePath: "domains/a.md", mtimeMs: 7, bytes: "IyBBCg==" }] },
    { command: "open_vault_changed", openId: 4, files: [{ relativePath: "domains/a.md", mtimeMs: 8, bytes: null }] },
    { command: "open_vault_resync", openId: 4 },
  ]);
});

test("an answer the app also gives comes back as it came", async () => {
  const answer = { error: "stale-open" };
  assert.deepEqual(await resyncOpenFolder(9, async () => answer), answer);
});

test("a refusal the app never gives ends the run that caused it", () => {
  for (const error of ["file-malformed", "request-malformed: missing field"]) {
    const script = `
      import { resyncOpenFolder } from ${JSON.stringify(MODULE)};
      resyncOpenFolder(1, async () => (${JSON.stringify({ error })})).catch(() => {});`;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 20_000 });
    assert.notEqual(run.status, 0);
    assert.ok(run.stderr.includes(`The faked app could not ask open_vault_resync: ${error}`), run.stderr);
  }
});

test("a folder on disk is read with its times and bytes, and no hidden entry", () => {
  const root = mkdtempSync(path.join(tmpdir(), "open-folder-program-"));
  try {
    mkdirSync(path.join(root, "domains"));
    mkdirSync(path.join(root, ".git"));
    writeFileSync(path.join(root, "domains", "a.md"), "# A\n");
    writeFileSync(path.join(root, ".env"), "SECRET=1\n");
    writeFileSync(path.join(root, ".git", "HEAD"), "ref\n");
    const files = readFolderFiles(root);
    assert.deepEqual(
      files.map(({ relativePath, content }) => [relativePath, Buffer.from(content).toString("utf8")]),
      [["domains/a.md", "# A\n"]],
    );
    assert.ok(Number.isInteger(files[0].mtimeMs));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a page is given the bridge once", async () => {
  const exposed = [];
  const page = { exposeFunction: async (name) => void exposed.push(name) };
  await serveOpenFolder(page);
  await serveOpenFolder(page);
  assert.deepEqual(exposed, ["__askOpenFolder"]);
});
