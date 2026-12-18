import { describe, expect, it } from "vitest";

import storefrontManifest from "@/entities/docs-vault/data/sample-storefront.manifest.json";
import type { VaultManifest, VaultOntologyDerivation } from "@/entities/docs-vault";
import { deriveOntologyFromVault } from "@/entities/docs-vault/lib/derive-ontology-from-vault";
import { isContainmentRelation } from "@/entities/knowledge-graph";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import { DOME_PITCH_DEFAULT, DOME_YAW_DEFAULT } from "../../model/dome-view/camera/orbit";
import { DOME_NODE_FIT_ALLOWANCE_PX, domeWorldBounds } from "../../model/dome-view/camera/projection";
import { domeTurnBounds } from "../../model/dome-view/camera/turn-fit";
import { buildDomeModel } from "../../model/dome-view/dome-model.fixture";
import type { DomeInputNode, DomeModel } from "../../model/dome-view/dome-shapes";
import { worldToScreen } from "./topology-camera-math";
import { computeDomeFitCameraTarget } from "./target/fit-targets";

describe("computeDomeFitCameraTarget", () => {
  it("keeps a large dome inside the free canvas below the flat map's minimum zoom", () => {
    const bounds = { minX: -12_000, maxX: 8_000, minY: -5_000, maxY: 7_000 };
    const width = 1040;
    const height = 720;
    const insets = { left: 324, right: 64, top: 64, bottom: 48 };
    const radius = 12;
    const target = computeDomeFitCameraTarget(bounds, bounds, width, height, insets, radius, {
      cameraScaleMin: 0.24,
      cameraScaleMax: 2.6,
      domeFitFill: 0.98,
    });
    const camera = {
      x: { value: target.tx, velocity: 0 },
      y: { value: target.ty, velocity: 0 },
      scale: { value: target.tscale, velocity: 0 },
    };
    const topLeft = worldToScreen(camera, width, height, bounds.minX, bounds.minY);
    const bottomRight = worldToScreen(camera, width, height, bounds.maxX, bounds.maxY);

    expect(topLeft.x - radius).toBeGreaterThanOrEqual(insets.left);
    expect(topLeft.y - radius).toBeGreaterThanOrEqual(insets.top);
    expect(bottomRight.x + radius).toBeLessThanOrEqual(width - insets.right);
    expect(bottomRight.y + radius).toBeLessThanOrEqual(height - insets.bottom);
    expect(target.tscale).toBeLessThan(0.24);
  });
});

const TOKENS = { cameraScaleMin: 0.24, cameraScaleMax: 2.6, domeFitFill: 0.98 };
/** The canvas and the bands Neural's fit keeps clear, as the app measures them with INDEX open and folded. */
const WINDOWS = [
  { canvas: "1512x900, INDEX folded", width: 1448, height: 900, insets: { left: 0, right: 0, top: 160, bottom: 64 } },
  { canvas: "1512x900, INDEX open", width: 1448, height: 900, insets: { left: 324, right: 0, top: 160, bottom: 64 } },
  { canvas: "1040x720, INDEX folded", width: 976, height: 720, insets: { left: 0, right: 0, top: 160, bottom: 81 } },
  { canvas: "1040x720, INDEX open", width: 976, height: 720, insets: { left: 324, right: 0, top: 160, bottom: 81 } },
];

/** Where the flat map stands a node only sets the cloud's world size, so any spread will do. */
const spread = (index: number) => ({ x: Math.cos(index * 2.4) * 300, y: Math.sin(index * 2.4) * 300 });

function domainsOf(count: number, members: number): DomeModel {
  const nodes: DomeInputNode[] = [{ id: "p", kind: "project", ...spread(0), parentId: null }];
  const edges: { sourceId: string; targetId: string }[] = [];
  for (let d = 0; d < count; d += 1) {
    nodes.push({ id: `d${d}`, kind: "domain", ...spread(nodes.length), parentId: "p" });
    edges.push({ sourceId: "p", targetId: `d${d}` });
    if (d > 0) edges.push({ sourceId: `d${d}m0`, targetId: `d${d - 1}m0` });
    for (let m = 0; m < members; m += 1) {
      nodes.push({ id: `d${d}m${m}`, kind: "capability", ...spread(nodes.length), parentId: `d${d}` });
      edges.push({ sourceId: `d${d}`, targetId: `d${d}m${m}` });
      if (m > 0) edges.push({ sourceId: `d${d}m${m}`, targetId: `d${d}m${count === 1 ? m - 1 : Math.floor(m / 2)}` });
    }
  }
  return buildDomeModel(nodes, edges);
}

function vaultOf({ nodes, edges }: VaultOntologyDerivation): DomeModel {
  const concepts = nodes.filter((node) => ["project", "domain", "capability", "element"].includes(node.kind));
  const parentOf = new Map(edges.filter((edge) => isContainmentRelation(edge.type)).map((edge) => [edge.to, edge.from]));
  return buildDomeModel(
    concepts.map(({ id, kind }, index) => ({ id, kind: kind as DomeInputNode["kind"], ...spread(index), parentId: parentOf.get(id) ?? null })),
    edges.map(({ from, to }) => ({ sourceId: from, targetId: to })),
  );
}

const SHAPES: { shape: string; build: () => DomeModel }[] = [
  { shape: "the storefront sample", build: () => vaultOf(deriveOntologyFromVault(storefrontManifest as unknown as VaultManifest)) },
  { shape: "this repository's vault", build: () => vaultOf(frozenVaultDerivation()) },
  { shape: "one domain, a chain of 12", build: () => domainsOf(1, 12) },
  { shape: "2 domains of 6", build: () => domainsOf(2, 6) },
  { shape: "6 domains of 5", build: () => domainsOf(6, 5) },
  { shape: "12 domains of 5", build: () => domainsOf(12, 5) },
];

describe.each(SHAPES)("Neural's whole-cloud fit of $shape", ({ build }) => {
  const model = build();
  const rest = domeWorldBounds(model, DOME_YAW_DEFAULT, DOME_PITCH_DEFAULT)!;
  const turn = domeTurnBounds(model, DOME_PITCH_DEFAULT)!;

  it.each(WINDOWS)("keeps every concept on the canvas at 360 yaws ($canvas)", ({ width, height, insets }) => {
    const fit = computeDomeFitCameraTarget(rest, turn, width, height, insets, DOME_NODE_FIT_ALLOWANCE_PX, TOKENS);
    const offCanvas: string[] = [];
    for (let degree = 0; degree < 360; degree += 1) {
      const at = domeWorldBounds(model, DOME_YAW_DEFAULT + (degree * Math.PI) / 180, DOME_PITCH_DEFAULT)!;
      const pastPx = Math.max(
        Math.max(at.maxX - fit.tx, fit.tx - at.minX) * fit.tscale - width / 2,
        Math.max(at.maxY - fit.ty, fit.ty - at.minY) * fit.tscale - height / 2,
      );
      if (!(pastPx <= 0)) offCanvas.push(`${degree} deg by ${pastPx.toFixed(0)} px`);
    }
    expect(offCanvas).toEqual([]);
  });

  it.each(WINDOWS)("draws the resting map at 0.85 or more of what its rest pose alone would fill ($canvas)", ({ width, height, insets }) => {
    const held = computeDomeFitCameraTarget(rest, turn, width, height, insets, DOME_NODE_FIT_ALLOWANCE_PX, TOKENS);
    const alone = computeDomeFitCameraTarget(rest, rest, width, height, insets, DOME_NODE_FIT_ALLOWANCE_PX, TOKENS);
    expect(held.tscale / alone.tscale).toBeGreaterThanOrEqual(0.85);
  });
});
