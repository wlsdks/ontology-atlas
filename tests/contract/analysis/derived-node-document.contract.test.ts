import { describe, expect, it } from "vitest";
import { resolveNodeDocument } from "@/entities/knowledge-graph";
import { folderOfDocs } from "@/tests/helpers/ontology-through-rust";

/**
 * Derived nodes (named only in another document's relation keys) are never called document nodes.
 * A clean vault has none, so this runs on a synthetic folder; `graph-truth-parity` holds the counts.
 */

/** A folder with one concept only another note names. */
const GHOST_ONTOLOGY = (await folderOfDocs([
  { slug: "capabilities/ghost-parent", frontmatter: { kind: "capability", title: "Ghost parent", elements: ["elements/ghost-node"] } },
])).ontology;

describe("derived nodes versus document nodes", () => {
  it("a name-only reference appears as a derived node yet is not called a document node (synthetic sample)", () => {
    const derivation = GHOST_ONTOLOGY;
    const ghost = derivation.nodes.find((n) => n.id === "element:ghost-node");
    expect(ghost).toBeTruthy();
    expect(ghost!.hasOwnDocument).toBe(false);
    const resolved = resolveNodeDocument({
      evidenceIds: [ghost!.sourceSlug],
      hasOwnDocument: false,
    });
    expect(resolved.ownSlug).toBeNull();
  });

  it("the sourceSlug of a derived node is someone else's document, so it is not promoted to its own document", () => {
    // Runs against the synthetic sample — a clean dogfood vault has 0 derived nodes, so
    // this loop would idle, and an idling gate guards nothing.
    const derivation = GHOST_ONTOLOGY;
    const ownSlugs = new Set(
      derivation.nodes.filter((n) => n.hasOwnDocument).map((n) => n.sourceSlug),
    );
    const derived = derivation.nodes.filter((n) => !n.hasOwnDocument);

    for (const stub of derived) {
      const resolved = resolveNodeDocument({
        evidenceIds: [stub.sourceSlug],
        hasOwnDocument: stub.hasOwnDocument,
      });
      expect(resolved.ownSlug).toBeNull();
      // That slug really is *another node's* document — the link works, but a label
      // saying "this node's document" would be a lie.
      expect(ownSlugs.has(stub.sourceSlug)).toBe(true);
    }
  });
});
