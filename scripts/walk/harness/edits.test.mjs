import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { HARNESS_EDITS, applyPageHarness, checkBuiltPage, editedText, screenReaches } from "./edits.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file) => readFileSync(path.join(ROOT, file), "utf8");

function rustSources() {
  return readdirSync(path.join(ROOT, "src-tauri/src"), { recursive: true })
    .filter((file) => file.endsWith(".rs"))
    .map((file) => `src-tauri/src/${file}`);
}

/** Where the words stand in a test's own text and nothing is opened. */
const NOT_A_CALL = new Set(["src-tauri/src/child_process/no_console.rs"]);

test("every edit still fits the source it changes", () => {
  for (const file of new Set(HARNESS_EDITS.map((entry) => entry.file))) {
    assert.notEqual(editedText(file, read(file)), read(file), file);
  }
});

test("no file panel, no other program and no Trash of the person's is reached from a hidden walk", () => {
  const files = rustSources();
  assert.ok(files.length > 100, `read ${files.length} Rust files`);
  const left = files
    .filter((file) => !NOT_A_CALL.has(file))
    .flatMap((file) => screenReaches(editedText(file, read(file))).map((call) => `${file}: ${call}`));
  assert.deepEqual(left, []);
});

test("what a walk copies never reaches the clipboard the person uses", () => {
  const entry = editedText("src/app/main.tsx", read("src/app/main.tsx"));
  assert.ok(entry.indexOf("walkCopied") > 0 && entry.indexOf("walkCopied") < entry.indexOf("createAtlasRouter({"));
  const native = rustSources().filter((file) => /clipboard|NSPasteboard|pbcopy/i.test(read(file)));
  assert.deepEqual(native, [], "native code that reaches the clipboard needs an edit of its own");
});

test("the page takes its edits before it is built, and a page built without them is refused", () => {
  const root = mkdtempSync(path.join(tmpdir(), "walk-edits-"));
  try {
    mkdirSync(path.join(root, "src/app"), { recursive: true });
    mkdirSync(path.join(root, "built/assets"), { recursive: true });
    cpSync(path.join(ROOT, "src/app/main.tsx"), path.join(root, "src/app/main.tsx"));
    applyPageHarness(root);
    assert.match(readFileSync(path.join(root, "src/app/main.tsx"), "utf8"), /walkCopied/);
    writeFileSync(path.join(root, "built/assets/main.js"), "navigator.clipboard.writeText(text)");
    assert.throws(() => checkBuiltPage(path.join(root, "built")), /without the walk's own clipboard/);
    writeFileSync(path.join(root, "built/assets/main.js"), "window.walkCopied=text");
    checkBuiltPage(path.join(root, "built"));
    const build = read("scripts/walk/walk.mjs");
    assert.ok(build.indexOf("applyPageHarness(source)") < build.indexOf('["build:app"]'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a line the source no longer has stops the build with its name", () => {
  assert.throws(() => editedText("src-tauri/src/app_shell/mod.rs", "fn reveal() {}"), /app_shell\/mod\.rs: expected once, found 0 times: Command::new\("\/usr\/bin\/open"\)/);
});

test("the product holds no part of the driver", () => {
  assert.deepEqual(rustSources().filter((file) => read(file).includes("hidden_walk")), []);
  assert.equal(read("src-tauri/Cargo.toml").includes("hidden_walk"), false);
});
