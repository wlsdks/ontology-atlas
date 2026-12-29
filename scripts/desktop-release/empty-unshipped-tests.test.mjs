import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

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

const SHIPPED = ["src/app.ts", "tests/fixtures/a.md", "src-tauri/crates/git-calls/src/tests.rs"];
const TESTS = ["tests/e2e/a.spec.ts", "tests/contract/b.contract.test.ts", "src-tauri/crates/git-calls/tests/c.rs"];

test("a release build finds the tests empty and everything else whole", () => {
  assert.deepEqual(emptied([...SHIPPED, ...TESTS], { CI: "true" }), { status: 0, stderr: "", left: SHIPPED });
});

test("it refuses a person's checkout, and one where it finds no test", () => {
  const onAComputer = emptied(TESTS, { CI: "" });
  assert.deepEqual([onAComputer.status, onAComputer.left], [1, TESTS]);
  assert.equal(emptied(SHIPPED, { CI: "true" }).status, 1);
});
