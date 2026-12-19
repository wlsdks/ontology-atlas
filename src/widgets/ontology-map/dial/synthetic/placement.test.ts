import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "@/tests/helpers/map-model";
import { describe, expect, it } from "vitest";

import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import type { VaultOntologyDerivation } from "@/entities/docs-vault";
import { capabilityTierRead, createDialPlacement } from "../placement";
import { ladderStep } from "../rings";
import type { DialModel } from "../dial-shapes";

import { synthesizeVaultGraph } from "@/tests/helpers/synth-vault";
import { storefrontOntology } from "@/tests/helpers/ontology-through-rust";

const STOREFRONT_ONTOLOGY = await storefrontOntology();

const KINDS = new Set(["project", "domain", "capability", "element"]);
type Node = { id: string; kind: string; title?: string };
type Edge = { from: string; to: string; type: string };

function modelOf(nodes: readonly Node[], edges: readonly Edge[]): DialModel {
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

function vault(d: VaultOntologyDerivation) {
  return { nodes: d.nodes as Node[], edges: d.edges as Edge[] };
}

const TIER_BY_KIND: Record<string, number> = { project: 0, domain: 2, capability: 3, element: 4 };
const TIER_FOLDERS = ["projects", "domains", "capabilities", "elements"];
const QUARTER_MIN = 400;

function tierOf(node: Node, folders: boolean): number {
  if (!folders) return TIER_BY_KIND[node.kind] ?? 5;
  const slash = node.id.indexOf("/");
  if (slash < 0) return 0;
  const at = TIER_FOLDERS.indexOf(node.id.slice(0, slash));
  return at < 0 ? 5 : at + 1;
}

function loaderBatches(nodes: readonly Node[], folders: boolean): { ids: Set<string>; tierRead: boolean }[] {
  const tiers = nodes.map((n) => tierOf(n, folders));
  const order = nodes.map((_, i) => i).sort((a, b) => tiers[a]! - tiers[b]! || a - b);
  const batches: { ids: Set<string>; tierRead: boolean }[] = [];
  const seen = new Set<string>();
  for (let tier = 0; tier <= 5; tier += 1) {
    const members = order.filter((i) => tiers[i] === tier);
    if (members.length === 0) continue;
    const cuts = members.length >= QUARTER_MIN ? [0.25, 0.5, 0.75, 1] : [1];
    let at = 0;
    for (const cut of cuts) {
      const end = Math.round(cut * members.length);
      for (; at < end; at += 1) seen.add(nodes[members[at]!]!.id);
      batches.push({ ids: new Set(seen), tierRead: folders ? capabilityTierRead(seen) : tier > 3 || (tier === 3 && cut === 1) });
    }
  }
  return batches;
}

interface Replay { heldAtEnd: number; stepsChanged: number; releases: number; states: string[] }

const stepsOf = (model: DialModel) => new Map(model.domains.map((d) => [d.id, ladderStep(model.dependents.get(d.id) ?? 0)] as const));

function replay(nodes: readonly Node[], edges: readonly Edge[], folders: boolean): Replay {
  const placement = createDialPlacement();
  const batches = loaderBatches(nodes, folders);
  let first: ReadonlyMap<string, number> | null = null;
  let last: ReadonlyMap<string, number> = new Map();
  let heldAtEnd = 0;
  let releases = 0;
  const states: string[] = [];
  batches.forEach((batch, k) => {
    const reading = k < batches.length - 1;
    const model = modelOf(nodes.filter((n) => batch.ids.has(n.id)), edges.filter((e) => batch.ids.has(e.from) && batch.ids.has(e.to)));
    const step = placement.next({ model, reading, capabilityTierRead: batch.tierRead, placedBefore: false });
    if (states.at(-1) !== step.state) states.push(step.state);
    if (step.released) releases += 1;
    if (step.state === "settled") heldAtEnd = step.held;
    if (step.state === "reading") return;
    last = stepsOf(step.model);
    first ??= last;
  });
  const started: ReadonlyMap<string, number> = first ?? last;
  const stepsChanged = [...last].filter(([id, step]) => started.has(id) && started.get(id) !== step).length;
  return { heldAtEnd, stepsChanged, releases, states };
}

describe("progressive dial placement replay", () => {
  it("real vaults: what is held at the end is what changes", () => {
    for (const derivation of [STOREFRONT_ONTOLOGY, frozenVaultDerivation()]) {
      const v = vault(derivation);
      const r = replay(v.nodes, v.edges, true);
      expect(r.heldAtEnd).toBe(r.stepsChanged);
    }
  });

  it.each([2000, 10000])("uniform synth %i changes no step after the capability tier", (n) => {
    for (const dependencies of [false, true]) {
      const g = synthesizeVaultGraph(n, { dependencies });
      const r = replay(g.nodes, g.edges, false);
      expect(r.states).toEqual(["reading", "provisional", "settled"]);
      expect(r.stepsChanged).toBe(0);
    }
  });

  it("layered 10,000: every step change is held, then applied in one event", () => {
    const g = synthesizeVaultGraph(10000, { shape: "layered", dependencies: true });
    const r = replay(g.nodes, g.edges, false);
    expect(r.stepsChanged).toBeGreaterThan(0);
    expect(r.heldAtEnd).toBe(r.stepsChanged);
    expect(r.releases).toBe(1);
  });
});
