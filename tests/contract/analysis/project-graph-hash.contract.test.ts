/**
 * The app (`src/shared/lib/project-source/project-source-graph-hash.mjs`) and the MCP server
 * (`src-tauri/crates/project-source/src/project_graph_hash.rs`) each hash a project and compare the
 * hash with receipts the other wrote, so one unequal hash reads as a changed ontology forever. Both
 * run `tests/fixtures/project-graph-hash-cases.json`; the Rust side in
 * `src-tauri/crates/project-source/tests/graph_hash_cases.rs`.
 */

import { describe, expect, it } from "vitest";

import CASES from "../../fixtures/project-graph-hash-cases.json";
import { buildProjectSourceGraphHash } from "@/shared/lib/project-source/project-source-graph-hash.mjs";
import { parseFrontmatter } from "@/shared/lib/vault-document/parse-frontmatter";

function documentsOf(testCase: (typeof CASES)[number]) {
  return testCase.documents.map((document) => ({
    slug: document.slug,
    frontmatter: parseFrontmatter(document.text).frontmatter,
  }));
}

describe("project graph hash contract: the app hashes a project as the server does", () => {
  it("runs a table that is not empty", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(7);
  });

  for (const testCase of CASES) {
    it(testCase.name, () => {
      expect(buildProjectSourceGraphHash(testCase.projectSlug, documentsOf(testCase))).toBe(testCase.hash);
    });
  }

  it("hashes alike whatever order the caller lists the documents in", () => {
    for (const testCase of CASES) {
      const reversed = documentsOf(testCase).reverse();
      expect(buildProjectSourceGraphHash(testCase.projectSlug, reversed), testCase.name).toBe(testCase.hash);
    }
  });
});
