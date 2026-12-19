import { describe, expect, it } from "vitest";

import type { VaultOntologyDerivation } from "@/entities/docs-vault";
import { isContainmentRelation } from "@/entities/knowledge-graph";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import { DOME_PITCH_DEFAULT, DOME_YAW_DEFAULT } from "../../model/dome-view/camera/orbit";
import { DOME_NODE_FIT_ALLOWANCE_PX, domeWorldBounds } from "../../model/dome-view/camera/projection";
import { domeTurnBounds } from "../../model/dome-view/camera/turn-fit";
import { layOutDome, type DomeInputNode } from "../../model/dome-view/dome-model.fixture";
import type { DomeModel } from "../../model/dome-view/dome-shapes";
import { flatAnchorOf } from "../../model/dome-view/flat-anchor";
import { worldToScreen } from "./topology-camera-math";
import { computeDomeFitCameraTarget } from "./target/fit-targets";
import { layOutNeuralCloud } from "@/tests/helpers/neural-cloud";
import { storefrontOntology } from "@/tests/helpers/ontology-through-rust";

const STOREFRONT_ONTOLOGY = await storefrontOntology();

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

interface Cloud {
  nodes: DomeInputNode[];
  model: DomeModel;
}

function domainsOf(count: number, members: number): Cloud {
  const nodes: DomeInputNode[] = [{ id: "p", kind: "project", ...spread(0), parentId: null }];
  const edges: { sourceId: string; targetId: string }[] = [];
  for (let d = 0; d < count; d += 1) {
    nodes.push({ id: `d${d}`, kind: "domain", ...spread(nodes.length), parentId: "p" });
    if (d > 0) edges.push({ sourceId: `d${d}m0`, targetId: `d${d - 1}m0` });
    for (let m = 0; m < members; m += 1) {
      nodes.push({ id: `d${d}m${m}`, kind: "capability", ...spread(nodes.length), parentId: `d${d}` });
      if (m > 0) edges.push({ sourceId: `d${d}m${m}`, targetId: `d${d}m${count === 1 ? m - 1 : Math.floor(m / 2)}` });
    }
  }
  return { nodes, model: layOutDome(nodes, edges) };
}

function vaultOf({ nodes, edges }: VaultOntologyDerivation): Cloud {
  const concepts = nodes.filter((node) => ["project", "domain", "capability", "element"].includes(node.kind));
  const parentOf = new Map(edges.filter((edge) => isContainmentRelation(edge.type)).map((edge) => [edge.to, edge.from]));
  const inputs = concepts.map(({ id, kind }, index) => ({ id, kind: kind as DomeInputNode["kind"], ...spread(index), parentId: parentOf.get(id) ?? null }));
  const { coords } = layOutNeuralCloud(
    inputs.map(({ id, kind }) => ({ id, label: id, kind })),
    edges.map(({ from, to, type }) => ({ source: from, target: to, relationType: type })),
  );
  return { nodes: inputs, model: { ...flatAnchorOf(inputs), coords } };
}

/** How far a concept sits from its domain in the cloud, root mean square, in world units: what a reader sees of a map's size. */
function conceptReach({ nodes, model }: Cloud): number {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const squares: number[] = [];
  for (const node of nodes) {
    let above = byId.get(node.parentId ?? "");
    while (above !== undefined && above.kind !== "domain") above = byId.get(above.parentId ?? "");
    if (above === undefined) continue;
    const [at, domain] = [model.coords.get(node.id)!, model.coords.get(above.id)!];
    squares.push((at.px - domain.px) ** 2 + (at.py - domain.py) ** 2 + (at.pz - domain.pz) ** 2);
  }
  return Math.sqrt(squares.reduce((sum, square) => sum + square, 0) / squares.length) * model.unit;
}

/**
 * `fillsTheWidthPx`: the concept reach at the resting zoom, in px for each of `WINDOWS`, with the pack
 * and the fit that filled the free width and let a turn run off the canvas. Recorded, so a smaller pack shows.
 */
const SHAPES: { shape: string; build: () => Cloud; fillsTheWidthPx: readonly [number, number, number, number] }[] = [
  { shape: "the storefront sample", build: () => vaultOf(STOREFRONT_ONTOLOGY), fillsTheWidthPx: [74.8, 74.8, 52.2, 52.2] },
  { shape: "this repository's vault", build: () => vaultOf(frozenVaultDerivation()), fillsTheWidthPx: [116.5, 116.5, 81.3, 81.3] },
  { shape: "one domain, a chain of 12", build: () => domainsOf(1, 12), fillsTheWidthPx: [188.9, 188.9, 131.8, 131.8] },
  { shape: "2 domains of 6", build: () => domainsOf(2, 6), fillsTheWidthPx: [233.9, 180.7, 156.4, 103.1] },
  { shape: "6 domains of 5", build: () => domainsOf(6, 5), fillsTheWidthPx: [78.0, 78.0, 54.4, 54.4] },
  { shape: "12 domains of 5", build: () => domainsOf(12, 5), fillsTheWidthPx: [73.3, 66.6, 51.2, 38.0] },
  { shape: "24 domains of 5", build: () => domainsOf(24, 5), fillsTheWidthPx: [32.3, 32.3, 22.6, 22.6] },
  { shape: "41 domains of 5", build: () => domainsOf(41, 5), fillsTheWidthPx: [26.2, 26.2, 18.3, 17.9] },
  { shape: "90 domains of 5", build: () => domainsOf(90, 5), fillsTheWidthPx: [18.5, 18.5, 12.9, 12.9] },
];

describe.each(SHAPES)("Neural's whole-cloud fit of $shape", ({ build, fillsTheWidthPx }) => {
  const cloud = build();
  const { model } = cloud;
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

  it.each(WINDOWS.map((window, index) => ({ ...window, recordedPx: fillsTheWidthPx[index]! })))(
    "draws the resting map at 0.9 or more of the $recordedPx px recorded ($canvas)",
    ({ width, height, insets, recordedPx }) => {
      const { tscale } = computeDomeFitCameraTarget(rest, turn, width, height, insets, DOME_NODE_FIT_ALLOWANCE_PX, TOKENS);
      expect((conceptReach(cloud) * tscale) / recordedPx).toBeGreaterThanOrEqual(0.9);
    },
  );
});
