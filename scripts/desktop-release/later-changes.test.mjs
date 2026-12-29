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
});

const SHIPPED = [
  "src/app/x.tsx", "src/app/x.test.tsx", "src-tauri/src/tests.rs", "src-tauri/crates/git-calls/src/tests/a.rs", "tests/fixtures/a.md",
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

test("only a browser spec or a workflow that runs none of them leaves the Rust tests' verdict as it was", () => {
  const isHarmless = UNTOUCHED_BY.rustTests;
  assert.equal(judge({ isHarmless }), "");
  assert.equal(judge({ isHarmless, files: { e: [{ filename: ".github/workflows/release-macos.yml" }] } }), "");
  assert.match(judge({ isHarmless, files: { e: [{ filename: ".github/workflows/windows-beta-check.yml" }] } }), /windows-beta-check/);
  assert.match(judge({ isHarmless, files: { e: [{ filename: "tests/e2e/organization/fixture-map.json" }] } }), /fixture-map/);
  assert.match(judge({ isHarmless, files: { e: [{ filename: "src-tauri/crates/git-calls/tests/locks.rs" }] } }), /locks\.rs/);
});
