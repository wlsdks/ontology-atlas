import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "@/tests/helpers/map-model";
import { describe, expect, it } from "vitest";

import { branchDialOf } from "@/tests/helpers/radial-layouts";
import type { DialModel } from "../dial-shapes";

import { synthesizeVaultGraph } from "@/tests/helpers/synth-vault";

const tokens = { pitch: 34, orphanPitch: 0.5, spiralC: 0.61, spiralK0: 4.5 };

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

describe("a branch's dial on synthetic vaults", () => {
  for (const [total, shape] of [
    [2000, "uniform"],
    [10000, "uniform"],
    [10000, "layered"],
  ] as const) {
    it(`synth ${total} ${shape}: every concept placed, preview branches apart, capabilities a pitch apart`, () => {
      const graph = synthesizeVaultGraph(total, { shape });
      const scene = branchDialOf(modelOf(graph.nodes, graph.edges), tokens);
      expect(graph.nodes.filter((n) => KINDS.has(n.kind) && !scene.positions.has(n.id)).map((n) => n.id)).toEqual([]);
      expect(scene.branches).toBe(true);
      expect(new Set([...scene.positions.values()].map((p) => `${p.x}:${p.y}`)).size).toBe(scene.positions.size);
      const preview = scene.clusters.flatMap((c) => [c.chip, ...c.items.slice(0, scene.branchPreviewRows).map((it) => ({ x: it.x, y: it.y }))]);
      for (let i = 0; i < preview.length; i += 1) {
        for (const b of preview.slice(i + 1)) expect(Math.hypot(preview[i]!.x - b.x, preview[i]!.y - b.y)).toBeGreaterThanOrEqual(tokens.pitch);
      }
      for (const c of scene.clusters) for (const it of c.items) expect(Math.sign(it.x - c.chip.x)).toBe(c.branchSide);
      for (const c of scene.clusters) {
        if (c.items.length > 200) continue;
        for (let i = 0; i < c.items.length; i += 1) {
          for (let j = i + 1; j < c.items.length; j += 1) {
            expect(Math.hypot(c.items[i]!.x - c.items[j]!.x, c.items[i]!.y - c.items[j]!.y)).toBeGreaterThanOrEqual(0.99 * tokens.pitch);
          }
        }
      }
    });
  }
});
