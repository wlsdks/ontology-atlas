import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { HARNESS_EDITS, applyPageHarness, assertPageKeepsCopies, editedText, screenReaches } from "./edits.mjs";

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

test("no file panel and no other program can open from a hidden walk", () => {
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

test("a page built without the guard on copying stops the build", () => {
  const root = mkdtempSync(path.join(tmpdir(), "walk-page-"));
  try {
    mkdirSync(path.join(root, "src/app"), { recursive: true });
    writeFileSync(path.join(root, "src/app/main.js"), "navigator.clipboard.writeText('x')");
    assert.throws(() => assertPageKeepsCopies(root), /own clipboard/);
    writeFileSync(path.join(root, "src/app/main.tsx"), read("src/app/main.tsx"));
    applyPageHarness(root);
    writeFileSync(path.join(root, "src/app/main.js"), readFileSync(path.join(root, "src/app/main.tsx")));
    assertPageKeepsCopies(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a line the source no longer has stops the build with its name", () => {
  assert.throws(() => editedText("src-tauri/src/library/reveal.rs", "fn reveal() {}"), /reveal\.rs: expected once, found 0 times: Command::new\("open"\)/);
});

test("the product holds no part of the driver", () => {
  assert.deepEqual(rustSources().filter((file) => read(file).includes("hidden_walk")), []);
  assert.equal(read("src-tauri/Cargo.toml").includes("hidden_walk"), false);
});
