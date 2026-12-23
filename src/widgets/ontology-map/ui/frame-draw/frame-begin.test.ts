import { describe, expect, it } from "vitest";

import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { FrameDrawParams } from "./frame-draw-params";
import { beginFrame } from "./frame-begin";

const tokens = { spotlightRestAlpha: 0.65, pathRestAlpha: 0.3, groupRestAlpha: 0.14, canvasBgParallax: 0 } as OntologyMapTokens;
const at = { value: 0, velocity: 0 };

const sinkIn = (mapLensKind: "recent" | "path" | "constellation") => beginFrame({
  world: { nodes: [], nodeById: new Map() }, camera: { x: at, y: at, scale: { value: 1, velocity: 0 } }, now: 0, viewportWidth: 100, viewportHeight: 100, tokens,
  colorFocusedNodeId: null, colorSelectedEdge: null, reducedMotion: false, realmDepthById: null, realmDepthParallax: null,
  spotlightIds: new Set(["a"]), mapLensKind, spotlightRamp: 1,
} as unknown as FrameDrawParams).spotlightSink;

describe("what a lens leaves of the rest of the map", () => {
  it("dims the map round an opened group as round a chosen concept, below a path's and the recent changes' outline", () => {
    expect(sinkIn("constellation")(false)).toBeCloseTo(0.14);
    expect(sinkIn("path")(false)).toBeCloseTo(0.3);
    expect(sinkIn("recent")(false)).toBeCloseTo(0.65);
    expect(sinkIn("constellation")(true)).toBe(1);
  });
});
