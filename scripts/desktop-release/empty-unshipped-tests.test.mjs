import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { isRustTest } from "./later-changes.mjs";

const script = fileURLToPath(new URL("./empty-unshipped-tests.mjs", import.meta.url));

/** Runs the script in a repository of `files`; answers with what it said and what each file holds after. */
function emptied(files, env) {
  const root = mkdtempSync(path.join(tmpdir(), "empty-tests-"));
  try {
    for (const file of files) {
      mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(root, file), "words");
    }
    const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
    const run = (command, args, more = {}) => spawnSync(command, args, { cwd: root, encoding: "utf8", env: { ...own, ...more } });
    run("git", ["init", "-q"]);
    run("git", ["add", "."]);
    const { status, stderr } = run(process.execPath, [script], env);
    return { status, stderr, left: files.filter((file) => readFileSync(path.join(root, file), "utf8") !== "") };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const SHIPPED = ["src/app.ts", "tests/fixtures/a.md", "src-tauri/crates/git-calls/src/lib.rs"];
const TESTS = ["tests/e2e/a.spec.ts", "tests/contract/b.contract.test.ts", "src-tauri/crates/git-calls/tests/c.rs", "src-tauri/crates/git-calls/src/tests.rs", "src/page.test.tsx"];

test("a release build finds the tests empty and everything else whole", () => {
  assert.deepEqual(emptied([...SHIPPED, ...TESTS], { CI: "true" }), { status: 0, stderr: "", left: SHIPPED });
});

test("it refuses a person's checkout, and one where it finds no test", () => {
  const onAComputer = emptied(TESTS, { CI: "" });
  assert.deepEqual([onAComputer.status, onAComputer.left], [1, TESTS]);
  assert.equal(emptied(SHIPPED, { CI: "true" }).status, 1);
});

/** The modules a Rust file declares in other files, each with the file and whether only a test build compiles it. */
function declaredModules(file, source) {
  const folder = path.posix.dirname(file);
  const own = ["lib.rs", "main.rs", "mod.rs"].includes(path.posix.basename(file)) ? folder : file.slice(0, -".rs".length);
  return [...source.matchAll(/^([ \t]*)(?:pub(?:\([a-z: ]+\))? )?mod ([a-z0-9_]+);/gm)].flatMap(({ 1: indent, 2: name, index }) => {
    const before = source.slice(0, index).split(/\n[ \t]*\n|;[ \t]*\n/).at(-1);
    const named = /#\[path = "([^"]+)"\]/.exec(before)?.[1];
    const files = named ? [path.posix.join(folder, named), path.posix.join(own, named)] : indent ? [`${own}/tests/${name}.rs`] : [`${own}/${name}.rs`, `${own}/${name}/mod.rs`];
    return files.map((target) => ({ target, from: file, isForTests: /cfg\((?:all\()?test\b|cfg\(any\(test, feature = "test-hooks"\)\)/.test(before) }));
  });
}

test("this workspace: only a test build compiles the Rust files a release build empties", () => {
  const files = spawnSync("git", ["ls-files", "src-tauri/*.rs"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).stdout.trim().split("\n");
  const declarations = Map.groupBy(files.flatMap((file) => declaredModules(file, readFileSync(file, "utf8"))), ({ target }) => target);
  const isTestOnly = (file) => (declarations.get(file) ?? []).length > 0 && declarations.get(file).every(({ isForTests, from }) => isForTests || (isRustTest(from) && isTestOnly(from)));
  const besideCode = files.filter((file) => isRustTest(file) && !/^src-tauri\/(?:crates\/[a-z0-9-]+\/)?tests\//.test(file));
  assert.ok(besideCode.length > 100, `${besideCode.length} test modules were found`);
  assert.deepEqual(besideCode.filter((file) => !isTestOnly(file)), []);
  assert.equal(isTestOnly("src-tauri/crates/git-calls/src/lib.rs"), false);
});
