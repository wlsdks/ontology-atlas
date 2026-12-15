/**
 * The app (`src/shared/lib/project-source/project-source-graph-hash.mjs`) and the MCP server
 * (`src-tauri/crates/project-source/src/project_graph_hash.rs`) each hash a project and compare the
 * hash with receipts the other wrote, so one unequal hash reads as a changed ontology forever. Both
 * run `tests/fixtures/project-graph-hash-cases.json`; the Rust side in
 * `src-tauri/crates/project-source/tests/graph_hash_cases.rs`. Each text becomes the document the
 * app's vault read builds (`buildMdEntry`), title and all, so the table hashes what the app hashes.
 */

import { describe, expect, it } from "vitest";

import CASES from "../../fixtures/project-graph-hash-cases.json";
import { buildMdEntry } from "@/entities/docs-vault/lib/local-manifest/md-entry";
import { buildProjectSourceGraphHash } from "@/shared/lib/project-source/project-source-graph-hash.mjs";

function documentsOf(testCase: (typeof CASES)[number]) {
  return testCase.documents.map((document) => {
    const { doc } = buildMdEntry(
      { relativePath: `${document.slug}.md`, kind: "md", handle: {} as FileSystemFileHandle },
      document.text,
      0,
      (value) => value,
    );
    if (!doc) throw new Error(`${testCase.name}: no document was built for ${document.slug}`);
    return doc;
  });
}

describe("project graph hash contract: the app hashes a project as the server does", () => {
  it("runs a table that is not empty", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(9);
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
