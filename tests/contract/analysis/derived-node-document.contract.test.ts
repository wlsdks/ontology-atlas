import { describe, expect, it } from "vitest";
import { resolveNodeDocument } from "@/entities/knowledge-graph";
import { folderOfDocs } from "@/tests/helpers/ontology-through-rust";

/**
 * Derived nodes (named only in another document's relation keys) are never called document nodes.
 * A clean vault has none, so this runs on a synthetic folder; `graph-truth-parity` holds the counts.
 */

/** A folder with one concept only another note names. */
const { nodes } = (await folderOfDocs([
  { slug: "capabilities/ghost-parent", frontmatter: { kind: "capability", title: "Ghost parent", elements: ["elements/ghost-node"] } },
])).ontology;

describe("derived nodes versus document nodes", () => {
  it("a name-only reference is a node whose sourceSlug is another node's document, never its own", () => {
    const ghost = nodes.find((node) => node.id === "element:ghost-node");
    expect(ghost).toMatchObject({ hasOwnDocument: false });
    expect(nodes.filter((node) => node.hasOwnDocument).map((node) => node.sourceSlug)).toContain(ghost!.sourceSlug);
    expect(resolveNodeDocument({ evidenceIds: [ghost!.sourceSlug], hasOwnDocument: false }).ownSlug).toBeNull();
  });
});
