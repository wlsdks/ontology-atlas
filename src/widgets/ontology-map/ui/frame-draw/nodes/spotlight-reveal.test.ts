import { describe, expect, it } from "vitest";

import { productCssValue } from "@/tests/helpers/map-motion/product-css";
import { RECENT_SPOTLIGHT_REVEAL_MAX } from "../../../model/visibility/tier-visibility";
import { resolveOntologyMapTokens } from "../../../tokens/read-map-tokens";
import { beginFrame } from "../frame-begin";
import type { FrameDrawParams } from "../frame-draw-params";
import { prepareFocus } from "../frame-focus";
import { computeNodeAlpha } from "./node-alpha";

const tokens = resolveOntologyMapTokens(productCssValue);

/** The alphas of a lit and an unlit capability at overview zoom, where the tier hides both. */
function alphasUnder(mapLensKind: string, litCount: number, spotlightRamp: number): { lit: number; unlit: number } {
  const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const nodes = ["lit", "unlit"].map((name, i) => ({ id: name, slug: name, label: name, kind: "capability", x: i * 100, y: 0, vx: 0, vy: 0, isHub: false }));
  const world = {
    nodes, edges: [], bounds, spineBounds: bounds, neighborMap: new Map(), edgeIndexByNode: new Map(), childrenByParent: new Map(),
    nodeById: new Map(nodes.map((node) => [node.id, node])),
  };
  const spotlightIds = new Set(["lit", ...Array.from({ length: litCount - 1 }, (_, i) => `elsewhere-${i}`)]);
  const frame = beginFrame({
    world, camera: { x: { value: 0, velocity: 0 }, y: { value: 0, velocity: 0 }, scale: { value: 1, velocity: 0 } },
    tokens, now: 0, zoomRatio: 1, viewportWidth: 800, viewportHeight: 600, focusedNodeId: null, colorFocusedNodeId: null, selectedEdge: null,
    colorSelectedEdge: null, spotlightIds, spotlightRamp, mapLensKind, previewEdge: null, clusteredIds: new Set(), clusterChips: [],
    realmTierKinds: null, realmDepthById: null, realmDepthParallax: null, realmOutsideReturnAlphaById: null, reducedMotion: false,
    appearById: new Map(), bornNodeIds: null, egoRevealById: new Map(), focusRampById: new Map(),
  } as unknown as FrameDrawParams);
  const alphas = computeNodeAlpha(frame, prepareFocus(frame)).effectiveAlphaById;
  return { lit: alphas.get("lit")!, unlit: alphas.get("unlit")! };
}

describe("a lens shows its concepts where the zoom hides their kind", () => {
  it.each(["constellation", "path", "recent"])("draws a lit concept of the %s lens and no other", (lens) => {
    expect(alphasUnder(lens, 3, 1)).toEqual({ lit: 1, unlit: 0 });
  });

  it("raises it with the lens instead of at once", () => {
    expect(alphasUnder("constellation", 3, 0.4).lit).toBeCloseTo(0.4);
  });

  it("reveals nothing for more recent changes than the map can name", () => {
    expect(alphasUnder("recent", RECENT_SPOTLIGHT_REVEAL_MAX + 1, 1).lit).toBe(0);
  });
});
