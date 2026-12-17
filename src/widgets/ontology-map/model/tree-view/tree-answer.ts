import { askTreeLayout } from "@/shared/lib/open-vault/view-layout/view-layout-client";
import type { TreeLayoutReply } from "@/shared/lib/open-vault/view-layout/tree-layout-wire";
import type { TreeInputEdge, TreeInputNode } from "../containment-tree";
import type { TreeLayout, TreeModel } from "./tree-shapes";

/**
 * The tree a reply describes, for the nodes it was asked with. A fork, and the trunk of a folder
 * with no project, has no concept, so no id and an empty label. O(nodes).
 */
export function readTree(nodes: readonly TreeInputNode[], reply: TreeLayoutReply): TreeLayout {
  const { kinds, looseRoot, centreHeight, radius, position, control, widthStart, widthEnd, bound, childPitch, reach } = reply;
  const concepts = Array.from(reply.concept, (concept) => nodes[concept]);
  const ids = concepts.map((node) => node?.id ?? null);
  const indexOf = new Map<string, number>();
  ids.forEach((id, at) => {
    if (id !== null) indexOf.set(id, at);
  });
  const model: TreeModel = {
    count: kinds.length,
    ids,
    labels: concepts.map((node) => node?.label ?? ""),
    kinds,
    parent: reply.parent,
    subtreeEnd: reply.subtreeEnd,
    concepts: reply.concepts,
    capabilities: reply.capabilities,
    elements: reply.elements,
    indexOf,
    needsStart: reply.needsStart,
    needs: reply.needs,
    usedByStart: reply.usedByStart,
    usedBy: reply.usedBy,
    looseRoot,
  };
  return { model, position, control, widthStart, widthEnd, bound, childPitch, reach, centre: [0, centreHeight, 0], radius };
}

/** The tree Rust lays out for a graph. Rejects as `askTreeLayout` does. */
export async function askTree(nodes: readonly TreeInputNode[], edges: readonly TreeInputEdge[]): Promise<TreeLayout> {
  return readTree(nodes, await askTreeLayout({ concepts: nodes, relations: edges }));
}
