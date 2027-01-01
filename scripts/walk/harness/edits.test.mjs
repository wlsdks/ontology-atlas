import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { repositoryFiles } from "../../../tests/helpers/repository-files.ts";
import { areaCrates } from "../../lib/area-crates.mjs";
import { HARNESS_EDITS, applyPageHarness, assertPageKeepsCopies, editedText, screenReaches } from "./edits.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file) => readFileSync(path.join(ROOT, file), "utf8");

function rustSources() {
  const folders = ["src-tauri/src", ...areaCrates(ROOT).map((name) => `src-tauri/crates/${name}/src`)];
  return repositoryFiles(folders).filter((file) => file.endsWith(".rs"));
}

/** Where the words stand in a test's own text and nothing is opened. */
const NOT_A_CALL = new Set(["src-tauri/src/no_console.rs"]);

test("every edit still fits the source it changes", () => {
  for (const file of new Set(HARNESS_EDITS.map((entry) => entry.file))) {
    assert.notEqual(editedText(file, read(file)), read(file), file);
  }
});

test("no file panel, no other program, no notice and no Trash of the person's is reached from a hidden walk", () => {
  const files = rustSources();
  assert.ok(files.length > 100, `read ${files.length} Rust files`);
  const left = files
    .filter((file) => !NOT_A_CALL.has(file))
    .flatMap((file) => screenReaches(editedText(file, read(file))).map((call) => `${file}: ${call}`));
  assert.deepEqual(left, []);
});

test("a notice left as it is in the source is found", () => {
  for (const file of ["src-tauri/src/app_shell/control_tower.rs", "src-tauri/src/features/agent_attention.rs"]) {
    assert.ok(screenReaches(read(file)).some((call) => call.endsWith(".show()")), file);
  }
});

test("what a walk copies never reaches the clipboard the person uses", () => {
  const entry = editedText("src/app/main.tsx", read("src/app/main.tsx"));
  assert.ok(entry.indexOf("walkCopied") > 0 && entry.indexOf("walkCopied") < entry.indexOf("createAtlasRouter({"));
  const native = rustSources().filter((file) => /clipboard|NSPasteboard|pbcopy/i.test(read(file)));
  assert.deepEqual(native, [], "native code that reaches the clipboard needs an edit of its own");
});

test("each place that opens the login Keychain has an edit that keeps a walk out of it", () => {
  const opens = rustSources().filter((file) => /(?:keychain|protected)::Store::new|"\/usr\/bin\/security"/.test(read(file)));
  assert.equal(opens.length, 3, opens.join(", "));
  for (const file of opens) assert.match(editedText(file, read(file)), /_STAND_IN \|\| cfg!\(not\(test\)\)|"exit 44"\]\);\n    finds_no_item/, file);
});

test("a walk's drag holds its button until the release", () => {
  const entry = editedText("src/app/main.tsx", read("src/app/main.tsx"));
  const shim = entry.slice(entry.indexOf("let walkHeldButtons"), entry.indexOf("const page = readEmbeddedPage();")).replace(" as const", "");
  assert.ok(shim.length > 0);
  const heard = {};
  class MouseEvent {}
  new Function("window", "MouseEvent", shim)({ addEventListener: (type, listener) => { heard[type] = listener; } }, MouseEvent);
  const { buttons: before } = new MouseEvent();
  heard.pointerdown({ button: 0 });
  const { buttons: pressed } = new MouseEvent();
  heard.pointerdown({ button: 2 });
  const { buttons: rightPressed } = new MouseEvent();
  heard.pointerup();
  assert.deepEqual([before, pressed, rightPressed, new MouseEvent().buttons], [0, 1, 2, 0]);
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
  assert.throws(() => editedText("src-tauri/src/app_shell/mod.rs", "fn reveal() {}"), /app_shell\/mod\.rs: expected once, found 0 times: Command::new\("\/usr\/bin\/open"\)/);
});

test("the product holds no part of the driver", () => {
  assert.deepEqual(rustSources().filter((file) => read(file).includes("hidden_walk")), []);
  assert.equal(read("src-tauri/Cargo.toml").includes("hidden_walk"), false);
});
