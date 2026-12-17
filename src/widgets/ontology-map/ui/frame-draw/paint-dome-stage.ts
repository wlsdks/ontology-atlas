import { lerpColorHex } from "../../render/grid";
import type { WorldEdge } from "../world/topology-world";
import {
  ZERO_DOME_FRAME,
  domeEdgeFrameAReused,
  domeEdgeFrameBReused,
  domeEdgeIndexReused,
  domeNodeFrameReused,
} from "./frame-state";
import type { FrameInputs } from "./frame-begin";
import type { EdgePrep } from "./edges/edge-prep";

const domeEdgeOrderReused: WorldEdge[] = [];
const domeEdgeDepthReused: number[] = [];

/** In 3D the edges draw far to near, so a near line crosses over a far one. */
export function paintDomeStage(frame: FrameInputs, edges: EdgePrep) {
  const { tokens, farT, world, domeOn } = frame;
  const { edgeAlphaReused, edgeEnds } = edges;
  const domeHaloColor = domeOn ? lerpColorHex(tokens.canvasBgNear, tokens.canvasBgFar, farT) : "";
  let edgeDrawOrder: readonly WorldEdge[] = world.edges;
  if (domeOn) {
    const edges = world.edges;
    domeEdgeDepthReused.length = 0;
    domeEdgeIndexReused.length = 0;
    domeEdgeFrameAReused.length = 0;
    domeEdgeFrameBReused.length = 0;
    for (let i = 0; i < edges.length; i += 1) {
      const sourceIndex = edgeEnds.source[i];
      const targetIndex = edgeEnds.target[i];
      const fA = sourceIndex >= 0 ? domeNodeFrameReused[sourceIndex] : ZERO_DOME_FRAME;
      const fB = targetIndex >= 0 ? domeNodeFrameReused[targetIndex] : ZERO_DOME_FRAME;
      domeEdgeFrameAReused.push(fA);
      domeEdgeFrameBReused.push(fB);
      domeEdgeDepthReused.push((fA.u + fB.u) / 2);
      if (edgeAlphaReused[i] > 0.02) domeEdgeIndexReused.push(i);
    }
    domeEdgeIndexReused.sort((x, y) => domeEdgeDepthReused[y] - domeEdgeDepthReused[x]);
    domeEdgeOrderReused.length = 0;
    for (let i = 0; i < domeEdgeIndexReused.length; i += 1) domeEdgeOrderReused.push(edges[domeEdgeIndexReused[i]]);
    edgeDrawOrder = domeEdgeOrderReused;
  }
  return { domeHaloColor, edgeDrawOrder };
}

export type DomeStage = Readonly<ReturnType<typeof paintDomeStage>>;
