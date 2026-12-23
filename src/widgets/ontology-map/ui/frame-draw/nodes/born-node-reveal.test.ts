import { describe, expect, it } from "vitest";

import { productCssValue } from "@/tests/helpers/map-motion/product-css";
import { resolveOntologyMapTokens } from "../../../tokens/read-map-tokens";
import { stepTopologyPhysics, type PhysicsStepInput } from "../../frame-loop/topology-physics-step";
import { beginFrame } from "../frame-begin";
import type { FrameDrawParams } from "../frame-draw-params";
import { prepareFocus } from "../frame-focus";
import { computeNodeAlpha } from "./node-alpha";

/**
 * A concept an agent just made gets the same tier exemption as a click, so its appear ramp is not
 * multiplied by a tier alpha of 0 at overview zoom. CI records no screen, so the rise is read from the
 * frame step and the alpha it draws with: seen at tier 0, no one-frame pop, no falling back.
 */
const FRAME_MS = 1000 / 60;
const LONGEST_ENTRANCE_MS = Number.parseFloat(productCssValue("--motion-choreography"));

const tokens = resolveOntologyMapTokens(productCssValue);

/** The alpha a capability is drawn with at overview zoom, frame by frame, `born` having arrived in a rebuild while the other was there before. */
function drawnAlphas(frames: number, id: "born" | "settled", exempt = true): number[] {
  const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const nodes = ["born", "settled"].map((name, i) => ({ id: name, slug: name, label: name, kind: "capability", x: i * 100, y: 0, vx: 0, vy: 0, isHub: false }));
  const world = {
    nodes, edges: [], bounds, spineBounds: bounds, neighborMap: new Map(), edgeIndexByNode: new Map(), childrenByParent: new Map(),
    nodeById: new Map(nodes.map((node) => [node.id, node])),
  };
  const camera = { x: { value: 0, velocity: 0 }, y: { value: 0, velocity: 0 }, scale: { value: 1, velocity: 0 } };
  const appearById = new Map([["born", 0], ["settled", 1]]);
  const ramps = { emphasisById: new Map(), egoRevealById: new Map(), focusRampById: new Map() };
  return Array.from({ length: frames }, (_, at) => {
    const now = (at + 1) * FRAME_MS;
    stepTopologyPhysics({
      world, camera, target: { tx: 0, ty: 0, tscale: 1 }, damping: 1, overviewScale: 1, tokens, cameraAngularFrequency: 10, dt: FRAME_MS / 1000, now,
      focusedNodeId: null, pairFocusActive: false, hoveredNodeId: null, panelEmphasisNodeId: null, isDragging: false, reducedMotion: false,
      freezeCamera: true, rippleStartById: new Map(), appearById, ...ramps,
    } as unknown as PhysicsStepInput);
    const frame = beginFrame({
      world, camera, tokens, now, zoomRatio: 1, viewportWidth: 800, viewportHeight: 600, focusedNodeId: null, colorFocusedNodeId: null, selectedEdge: null,
      colorSelectedEdge: null, spotlightIds: null, spotlightRamp: 0, mapLensKind: "recent", previewEdge: null, clusteredIds: new Set(), clusterChips: [],
      realmTierKinds: null, realmDepthById: null, realmDepthParallax: null, realmOutsideReturnAlphaById: null, reducedMotion: false,
      appearById, bornNodeIds: exempt ? new Set(["born"]) : null, ...ramps,
    } as unknown as FrameDrawParams);
    return computeNodeAlpha(frame, prepareFocus(frame)).effectiveAlphaById.get(id)!;
  });
}

describe("a concept made this moment rises onto the map", () => {
  it("is drawn where the tier hides a capability that was there before", () => {
    expect(drawnAlphas(3, "settled")).toEqual([0, 0, 0]);
    expect(drawnAlphas(3, "born", false)).toEqual([0, 0, 0]);
    expect(drawnAlphas(3, "born").every((alpha) => alpha > 0)).toBe(true);
  });

  it("never jumps in one frame and never falls back, since either is a flicker", () => {
    const rise = drawnAlphas(120, "born");
    // Under the 70% first-frame hard-cut threshold (`docs/DESIGN-SYSTEM.md`, "Allocation and swaps").
    expect(rise[0]).toBeLessThan(0.7);
    for (let i = 1; i < rise.length; i += 1) expect(rise[i], `fell back at frame ${i}`).toBeGreaterThanOrEqual(rise[i - 1]!);
  });

  it("is up within the longest entrance the design allows", () => {
    expect(LONGEST_ENTRANCE_MS).toBeGreaterThan(0);
    expect(drawnAlphas(Math.floor(LONGEST_ENTRANCE_MS / FRAME_MS), "born").at(-1)).toBeGreaterThan(0.99);
  });
});
