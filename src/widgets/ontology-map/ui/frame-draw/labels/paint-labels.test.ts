import { describe, expect, it } from "vitest";

import { productCssValue } from "@/tests/helpers/map-motion/product-css";
import { silentContext } from "@/tests/helpers/map-motion/silent-canvas";
import { DISC_LABEL_TOP_K, LABEL_TOP_K } from "../../../model/visibility/label-lod";
import { resolveOntologyMapTokens } from "../../../tokens/read-map-tokens";
import { beginFrame } from "../frame-begin";
import type { FrameDrawParams } from "../frame-draw-params";
import { prepareFocus } from "../frame-focus";
import { lastDrawnLabelBoxes } from "../frame-state";
import type { NodeAlpha } from "../nodes/node-alpha";
import { beginNodeLayer } from "../nodes/node-layer";
import { paintLabels } from "./paint-labels";

const tokens = resolveOntologyMapTokens(productCssValue);
const PITCH = 200;
const COLUMNS = 8;

/** The names drawn at overview zoom with a capability of `neighbours` leaves selected, beside more domains than the frame may name, each with more relations than a leaf. */
function namedAround(neighbours: number): Set<string> {
  const leaves = Array.from({ length: neighbours }, (_, i) => `leaf-${i}`);
  const domains = Array.from({ length: LABEL_TOP_K * 2 }, (_, i) => `domain-${i}`);
  const nodes = ["selected", ...leaves, ...domains].map((id, i) => ({
    id, label: id, kind: id.startsWith("domain") ? "domain" : "capability", isHub: false, x: (i % COLUMNS) * PITCH, y: Math.floor(i / COLUMNS) * PITCH,
  }));
  const neighborMap = new Map<string, ReadonlySet<string>>([
    ["selected", new Set(leaves)],
    ...leaves.map((id) => [id, new Set(["selected"])] as const),
    ...domains.map((id) => [id, new Set(domains.filter((other) => other !== id))] as const),
  ]);
  const side = COLUMNS * PITCH;
  const ctx = silentContext();
  const frame = beginFrame({
    ctx, tokens, now: 0, zoomRatio: 1, viewportWidth: side * 2, viewportHeight: side * 2, reducedMotion: false,
    world: { nodes, edges: [], neighborMap, childrenByParent: new Map(), nodeById: new Map(nodes.map((node) => [node.id, node])) },
    camera: { x: { value: side / 2, velocity: 0 }, y: { value: side / 2, velocity: 0 }, scale: { value: 1, velocity: 0 } },
    focusedNodeId: "selected", colorFocusedNodeId: "selected", focusRampById: new Map(), selectedEdge: null, colorSelectedEdge: null, hoveredNodeId: null,
    previewEdge: null, spotlightIds: null, spotlightRamp: 0, mapLensKind: "recent", clusteredIds: new Set(), clusterChips: [],
    realmDepthById: null, realmDepthParallax: null, agentFocusNodeId: null,
  } as unknown as FrameDrawParams);
  const alpha = { effectiveAlphaById: new Map(nodes.map((node) => [node.id, 1])) } as unknown as NodeAlpha;
  paintLabels(frame, prepareFocus(frame), alpha, beginNodeLayer(frame), []);
  return new Set(lastDrawnLabelBoxes().map((box) => box.nodeId));
}

describe("the names of a selection's neighbours at overview zoom", () => {
  it("are all drawn while the selection has no more than the names one selection may try", () => {
    const named = namedAround(DISC_LABEL_TOP_K);
    expect([...named].filter((id) => id.startsWith("leaf"))).toHaveLength(DISC_LABEL_TOP_K);
    expect([...named].filter((id) => id.startsWith("domain")), "the busier domains fill the frame's own names").toHaveLength(LABEL_TOP_K);
  });

  it("stop at that many past it, so a hub does not wall the map with names", () => {
    expect([...namedAround(DISC_LABEL_TOP_K + 4)].filter((id) => id.startsWith("leaf"))).toHaveLength(DISC_LABEL_TOP_K);
  });
});
