import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "../../../../tests/helpers/map-model";
import { describe, expect, it } from "vitest";

import type { VaultOntologyDerivation } from "@/entities/docs-vault";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";

import { ladderStep } from "./rings";
import { storefrontOntology } from "@/tests/helpers/ontology-through-rust";

const STOREFRONT_ONTOLOGY = await storefrontOntology();

const KINDS = new Set(["project", "domain", "capability", "element"]);

function modelOf(nodes: readonly { id: string; kind: string; title?: string }[], edges: readonly { from: string; to: string; type: string }[]) {
  const treeNodes: MapConcept[] = nodes
    .filter((n) => KINDS.has(n.kind))
    .map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as MapConcept["kind"] }));
  const treeEdges: MapRelation[] = edges.map((e) => ({
    source: e.from,
    target: e.to,
    relationType: e.type,
  }));
  return mapModelOf(treeNodes, treeEdges);
}

function vaultModel(derivation: VaultOntologyDerivation) {
  return modelOf(derivation.nodes, derivation.edges);
}

function stepsByName(model: ReturnType<typeof modelOf>) {
  const out: Record<string, number> = {};
  for (const { id } of model.domains) out[id.replace(/^.*[/:]/, "")] = ladderStep(model.dependents.get(id) ?? 0);
  return out;
}

describe("ladderStep", () => {
  it("doubles per step and caps at five", () => {
    expect([0, 1, 2, 3, 4, 7, 8, 15, 16, 31, 32, 500].map(ladderStep)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });
});

describe("dependents and steps", () => {
  it("counts distinct source domains, not edges", () => {
    const model = modelOf(
      [
        { id: "a", kind: "domain" },
        { id: "b", kind: "domain" },
        { id: "c", kind: "domain" },
        { id: "a1", kind: "capability" },
        { id: "a2", kind: "capability" },
        { id: "b1", kind: "capability" },
        { id: "c1", kind: "capability" },
      ],
      [
        { from: "a", to: "a1", type: "contains" },
        { from: "a", to: "a2", type: "contains" },
        { from: "b", to: "b1", type: "contains" },
        { from: "c", to: "c1", type: "contains" },
        { from: "a1", to: "b1", type: "depends_on" },
        { from: "a2", to: "b1", type: "depends_on" },
        { from: "c1", to: "b1", type: "depends_on" },
        { from: "a1", to: "a2", type: "depends_on" },
      ],
    );
    expect(Object.fromEntries(model.dependents)).toEqual({ a: 0, b: 2, c: 0 });
    expect(stepsByName(model)).toEqual({ a: 0, b: 1, c: 0 });
  });

  it("storefront: three steps by dependents", () => {
    expect(stepsByName(vaultModel(STOREFRONT_ONTOLOGY))).toEqual({
      inventory: 2,
      order: 2,
      catalog: 1,
      marketing: 1,
      payment: 1,
      fulfillment: 1,
      customer: 0,
      loyalty: 0,
      support: 0,
    });
  });

  it("dogfood: two steps by dependents", () => {
    expect(stepsByName(vaultModel(frozenVaultDerivation()))).toEqual({
      "meaning-layer": 1,
      "code-evidence": 1,
      "agent-access": 0,
      "human-workbench": 0,
    });
  });
});
