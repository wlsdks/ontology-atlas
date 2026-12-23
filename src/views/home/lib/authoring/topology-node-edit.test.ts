import { describe, expect, it } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { derivationToInsight } from "@/features/vault-ontology/model/use-ontology-insight";
import { heldFolderThroughRust } from "@/tests/helpers/held-folder-through-rust";
import { resolveNodeVaultRef, resolveTopologyNodeEditTarget, resolveUnreadableDocument } from "./topology-node-edit";

describe("resolveUnreadableDocument, over a folder the app's own Rust code reads", () => {
  const head = "---\nkind: capability\nuid: aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ntitle: Refund\n";
  const pay = "---\nkind: capability\nuid: bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb\ntitle: Pay\ndependencies: [capabilities/refund]\n---\n\n# Pay\n";

  it("finds the file whose top block stopped closing, and none once the file is gone", async () => {
    const folder = await heldFolderThroughRust({ "capabilities/refund.md": `${head}---\n\n# Refund\n`, "capabilities/pay.md": pay });
    const unreadable = ({ ontology, manifest }: typeof folder.mirror) => {
      const refund = derivationToInsight(ontology).nodes.find(({ id }) => id === "capability:refund")!;
      return resolveUnreadableDocument(refund, manifest.docs);
    };
    expect(unreadable(folder.mirror)).toBeNull();
    expect(unreadable(await folder.save({ "capabilities/refund.md": `${head}\n# Refund\n` }))).toBe("capabilities/refund");
    expect(unreadable(await folder.save({ "capabilities/refund.md": null }))).toBeNull();
  });
});

describe("resolveNodeVaultRef", () => {
  const graphNode = (partial: Partial<KnowledgeGraphNode>) =>
    ({ id: "domain:code-evidence", kind: "domain", title: "Code evidence", evidenceIds: [], ...partial }) as KnowledgeGraphNode;

  it("names a documented node by its document's address", () => {
    expect(resolveNodeVaultRef(graphNode({ evidenceIds: ["domains/code-evidence"] }))).toBe(
      "domains/code-evidence",
    );
  });

  it("drops the bundled manifest's root segment", () => {
    expect(resolveNodeVaultRef(graphNode({ evidenceIds: ["ontology/domains/code-evidence"] }))).toBe(
      "domains/code-evidence",
    );
  });

  it("names a node without its own document by the reference the vault wrote, not by its citer", () => {
    expect(
      resolveNodeVaultRef(
        graphNode({ evidenceIds: ["capabilities/citer"], hasOwnDocument: false, ref: "domains/ghost" }),
      ),
    ).toBe("domains/ghost");
  });
});

const node = (evidenceIds: string[]): Pick<KnowledgeGraphNode, "evidenceIds"> => ({
  evidenceIds,
});

const doc = (slug: string, mtime?: number, frontmatter?: Record<string, unknown>) => ({
  slug,
  mtime,
  frontmatter,
});

describe("resolveTopologyNodeEditTarget", () => {
  it("edits the vault document matching evidenceIds[0]", () => {
    const docs = [doc("capabilities/auth", 111, { kind: "capability", domain: "auth" })];
    const target = resolveTopologyNodeEditTarget(node(["capabilities/auth"]), docs);
    expect(target).toEqual({
      vaultSlug: "capabilities/auth",
      mtime: 111,
      frontmatter: { kind: "capability", domain: "auth" },
    });
  });

  it("never offers the document that only names the concept, or an edit there would overwrite it", () => {
    expect(
      resolveTopologyNodeEditTarget({ evidenceIds: ["capabilities/auth"], hasOwnDocument: false }, [doc("capabilities/auth")]),
    ).toBeNull();
  });

  it("returns null for empty evidenceIds, a synthetic stub with no document", () => {
    expect(resolveTopologyNodeEditTarget(node([]), [doc("x")])).toBeNull();
  });

  it("returns null without a matching document, as in the static demo or no vault", () => {
    expect(resolveTopologyNodeEditTarget(node(["domains/ghost"]), [doc("capabilities/auth")])).toBeNull();
  });

  it("a document without frontmatter becomes an empty object", () => {
    const target = resolveTopologyNodeEditTarget(node(["elements/jwt"]), [doc("elements/jwt", 9)]);
    expect(target?.frontmatter).toEqual({});
  });
});
