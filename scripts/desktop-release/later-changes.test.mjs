import assert from "node:assert/strict";
import test from "node:test";

import { UNTOUCHED_BY, laterChangeProblems } from "./later-changes.mjs";

const spec = { filename: "tests/e2e/git/merge.spec.ts" };
const commit = (letter, parents = 1) => ({ sha: letter.repeat(40), parents: Array.from({ length: parents }, () => ({})) });
/** GitHub's comparison over `commits`, whose own files are `files` by the first letter of their id. */
const judge = ({ commits = [commit("e")], files = { e: [spec] }, isHarmless = UNTOUCHED_BY.releaseFiles, ...over }) =>
  laterChangeProblems(
    { status: "ahead", total_commits: commits.length, commits, files: Object.values(files).flat(), ...over },
    { filesOf: (sha) => files[sha[0]], isHarmless },
  ).join("\n");

test("the same commit, a merge that adds nothing and a repair of a test leave the built files as they were", () => {
  assert.equal(judge({ status: "identical", commits: [] }), "");
  assert.equal(judge({ commits: [commit("m", 2)], files: {} }), "");
  assert.equal(judge({ commits: [commit("e"), commit("m", 2)] }), "");
  assert.equal(judge({ files: { e: [{ filename: "src-tauri/crates/git-calls/tests/locks.rs" }, { filename: "tests/contract/release/x.contract.test.ts" }] } }), "");
  const besideTheCode = ["src/app/x.test.tsx", "scripts/ci/a.test.mjs", "src-tauri/src/tests.rs", "src-tauri/crates/git-calls/src/pages/tests/a.rs", "src-tauri/crates/git-calls/src/lock_tests.rs"];
  assert.equal(judge({ files: { e: besideTheCode.map((filename) => ({ filename })) } }), "");
});

const SHIPPED = [
  "src/app/x.tsx", "src/app/x.test.css", "src/app/test.ts", "src-tauri/src/protests.rs", "src-tauri/crates/git-calls/src/tests/a.txt", "tests/fixtures/a.md",
  ".github/workflows/build-release-files.yml", "src-tauri/Cargo.lock", "docs/ontology/README.md", "package.json", "other/tests/e2e/a.spec.ts",
  "tests/e2e", "src-tauri/crates/a/b/tests/c.rs",
];
for (const filename of SHIPPED) {
  test(`a later change of ${filename} is refused`, () => {
    assert.match(judge({ files: { e: [spec, { filename }] } }), /the release changed /);
  });
}

test("a file moved out of the product into the tests is refused by its old name", () => {
  assert.match(judge({ files: { e: [{ ...spec, previous_filename: "src/app/x.ts" }] } }), /changed src\/app\/x\.ts/);
});

test("a change that a later commit took back is refused, since the app shows a document's date", () => {
  const files = { e: [{ filename: "docs/ontology/README.md" }], f: [{ filename: "docs/ontology/README.md" }] };
  assert.match(judge({ commits: [commit("e"), commit("f")], files, ...{ } }), /changed docs\/ontology\/README\.md/);
  assert.match(
    laterChangeProblems({ status: "ahead", total_commits: 2, commits: [commit("e"), commit("f")], files: [] }, { filesOf: (sha) => files[sha[0]], isHarmless: UNTOUCHED_BY.releaseFiles }).join("\n"),
    /commit e{12} changed docs\/ontology\/README\.md[\s\S]*commit f{12}/,
  );
});

test("anything GitHub did not list whole is refused", () => {
  assert.match(judge({ status: "diverged" }), /does not contain the built commit \(diverged\)/);
  assert.match(judge({ total_commits: 300 }), /could not all be read/);
  assert.match(judge({ files: { e: Array.from({ length: 300 }, () => spec) } }), /too many files/);
  assert.match(laterChangeProblems({ status: "ahead", total_commits: 1, commits: [commit("m", 2)] }, { filesOf: () => [], isHarmless: () => true }).join(""), /could not be read/);
  const many = Array.from({ length: 41 }, () => commit("e"));
  assert.match(judge({ commits: many }), /41 commits came after/);
});

test("only what no crate reads leaves the Rust tests' verdict as it was", () => {
  const isHarmless = UNTOUCHED_BY.rustTests;
  assert.equal(judge({ isHarmless }), "");
  assert.equal(judge({ isHarmless, files: { e: [{ filename: ".github/workflows/release-macos.yml" }] } }), "");
  assert.match(judge({ isHarmless, files: { e: [{ filename: ".github/workflows/windows-beta-check.yml" }] } }), /windows-beta-check/);
  assert.match(judge({ isHarmless, files: { e: [{ filename: "tests/e2e/organization/fixture-map.json" }] } }), /fixture-map/);
  assert.match(judge({ isHarmless, files: { e: [{ filename: "src-tauri/crates/git-calls/tests/locks.rs" }] } }), /locks\.rs/);
  for (const filename of ["tests/contract/ci-gates/a.contract.test.ts", "scripts/ci/a.test.mjs"]) assert.equal(judge({ isHarmless, files: { e: [{ filename }] } }), "", filename);
  assert.match(judge({ isHarmless, files: { e: [{ filename: "src/app/x.test.tsx" }] } }), /x\.test\.tsx/, "a crate reads the page's own tests");
});

test("only a test of another runner leaves the browser suite's verdict as it was", () => {
  const isHarmless = UNTOUCHED_BY.browserSuite;
  for (const filename of ["src-tauri/crates/git-calls/tests/locks.rs", "src-tauri/crates/git-calls/src/tests.rs", "src/app/x.test.tsx", "tests/contract/ci-gates/a.contract.test.ts"]) {
    assert.equal(judge({ isHarmless, files: { e: [{ filename }] } }), "", filename);
  }
  // A spec reads this helper of the contract tests.
  for (const filename of ["tests/contract/architecture-routes.ts", "tests/e2e/git/merge.spec.ts", "src-tauri/crates/git-calls/src/lib.rs", ".github/workflows/e2e.yml"]) {
    assert.match(judge({ isHarmless, files: { e: [{ filename }] } }), /the release changed /, filename);
  }
});
