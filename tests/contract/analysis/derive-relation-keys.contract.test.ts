import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEPENDS_UNION_CASE, RELATION_KEY_CASES } from "../../fixtures/relation-keys-cases.mjs";
import { folderOfDocs } from "@/tests/helpers/ontology-through-rust";

/**
 * Relation keys are read by the MCP server (`GRAPH_ARRAY_KEYS` in
 * `src-tauri/crates/vault-document/src/schema.rs`, canonical) and by the open folder's graph, which
 * the map draws. A key the folder misses is lost on the human screen; the fixture table
 * `tests/fixtures/relation-keys-cases.mjs` states one case per server key and a folder is opened on each.
 */

const serverSchema = readFileSync(
  resolve(__dirname, "../../../src-tauri/crates/vault-document/src/schema.rs"),
  "utf8",
);
const serverGraphKeys = [
  ...(/pub const GRAPH_ARRAY_KEYS: \[&str; \d+\] = \[([^\]]+)\]/.exec(serverSchema)?.[1] ?? "").matchAll(/"([a-z_]+)"/g),
].map((match) => match[1]);

describe("relation-keys contract — the open folder reads every server relation key", () => {
  it("the fixture table covers the full set of the server's GRAPH_ARRAY_KEYS (a new key fails at once)", () => {
    const fixtureKeys = RELATION_KEY_CASES.map((c) => c.key).sort();
    expect(serverGraphKeys.length).toBeGreaterThanOrEqual(9);
    expect(fixtureKeys).toEqual([...serverGraphKeys].sort());
  });

  // Idling guard — with an empty table the loop below proves nothing.
  it("the fixture table is not an empty set", () => {
    expect(RELATION_KEY_CASES.length).toBeGreaterThanOrEqual(9);
  });

  for (const c of RELATION_KEY_CASES) {
    describe(`key: ${c.key}`, () => {
      it("the folder holds an edge from the same key", async () => {
        const result = (await folderOfDocs([{ slug: `fixtures/${c.key}-case`, frontmatter: c.frontmatter }])).ontology;
        const matched = result.edges.filter((e) => e.type === c.expectedEdgeType);
        expect(matched.length).toBeGreaterThanOrEqual(1);
      });
    });
  }

  describe("relation array scalar rejection — the folder never holds more relations than the server compiles", () => {
    for (const c of RELATION_KEY_CASES) {
      const sourceFrontmatter = c.frontmatter as Record<string, unknown>;
      const scalar = (sourceFrontmatter[c.key] as string[])[0];
      const frontmatter = { ...sourceFrontmatter, [c.key]: scalar };

      it(`holds no edge from a ${c.key} scalar`, async () => {
        const result = (await folderOfDocs([{ slug: `fixtures/${c.key}-scalar`, frontmatter: frontmatter }])).ontology;
        expect(result.edges.filter((edge) => edge.type === c.expectedEdgeType)).toEqual([]);
      });
    }
  });

  describe("dependencies + depends_on union — the same target only once", () => {
    it("holds 3 depends_on edges", async () => {
      const result = (await folderOfDocs([{ slug: "capabilities/union-case", frontmatter: DEPENDS_UNION_CASE.frontmatter }])).ontology;
      const targets = result.edges
        .filter((e) => e.type === "depends_on")
        .map((e) => e.to.split(":").at(-1))
        .sort();
      expect(targets).toEqual(DEPENDS_UNION_CASE.expectedRefs);
    });
  });
});
