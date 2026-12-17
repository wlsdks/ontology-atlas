import { seedDomeCoords } from './dome-seed';
import { createCouplingCloudRelaxer } from './coupling/coupling-cloud';
import { DOME_FIT_RADIUS } from './camera/projection';
import type { DomeInputNode, DomeModel } from './dome-shapes';

export const DOME_BUILD_SLICE_MS = 4;

export interface DomeModelBuild {
  /** Drawable from the start: the build rewrites its coords after every finished iteration. */
  model: DomeModel;
  /** null means already complete. */
  step: ((budgetMs: number) => boolean) | null;
}

/**
 * Builds the seed at once and hands only the cloud's relaxation to `step`
 * (see `CouplingCloudRelaxer`). With no relations the seed is the cloud.
 */
export function beginDomeModelBuild(
  nodes: readonly DomeInputNode[],
  edges: readonly { sourceId: string; targetId: string }[] = [],
): DomeModelBuild {
  let cx = 0;
  let cy = 0;
  for (const n of nodes) {
    cx += n.x;
    cy += n.y;
  }
  const count = Math.max(1, nodes.length);
  cx /= count;
  cy /= count;
  let radius = 0;
  for (const n of nodes) {
    const d = Math.hypot(n.x - cx, n.y - cy);
    if (d > radius) radius = d;
  }
  // Floor so a tiny vault does not collapse to a point.
  const unit = Math.max(radius, 220) / DOME_FIT_RADIUS;

  const coords = seedDomeCoords(nodes);
  const model: DomeModel = { centerX: cx, centerY: cy, unit, coords };
  if (edges.length > 0) {
    const relaxer = createCouplingCloudRelaxer(coords, nodes, edges);
    return { model, step: (budgetMs: number) => relaxer.step(budgetMs) };
  }
  return { model, step: null };
}

export function sameDomeLayoutInputs(
  a: { nodes: readonly { id: string; kind: string; parentId: string | null }[]; edges: readonly { sourceId: string; targetId: string }[] },
  b: { nodes: readonly { id: string; kind: string; parentId: string | null }[]; edges: readonly { sourceId: string; targetId: string }[] },
): boolean {
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false;
  for (let i = 0; i < a.nodes.length; i += 1) {
    const x = a.nodes[i];
    const y = b.nodes[i];
    if (x.id !== y.id || x.kind !== y.kind || x.parentId !== y.parentId) return false;
  }
  for (let i = 0; i < a.edges.length; i += 1) {
    if (a.edges[i].sourceId !== b.edges[i].sourceId || a.edges[i].targetId !== b.edges[i].targetId) return false;
  }
  return true;
}
