import { SELECTION_NUDGE_MARGIN_PX } from "../../../model/camera/flat-selection-camera";
import { layoutDial } from '../../../dial/layout';
import { branchPreviewRows } from '../../../dial/branches/layout';
import { dialOverviewPad } from '../../../dial/fit';
import type { DialModel, DialWorld, DialWorldInput, Point } from '../../../dial/dial-shapes';

/** The dial of one branch, laid out on the model of the concepts it holds. O(concepts). */
export function scopedBranches(model: DialModel, input: DialWorldInput): DialWorld {
  const scene = layoutDial(model, model.order, input.tokens, null);
  if (model.projectId === null) {
    const shown = scene.clusters.flatMap(c => [c.chip, ...c.items.slice(0, scene.branchPreviewRows ?? branchPreviewRows(scene.clusters.length))]);
    scene.extent = { ...scene.extent, minY: Math.min(...shown.map(p => p.y)) - input.tokens.pitch };
  }
  const pad = dialOverviewPad(scene, model, input.labels, input.measureText, input.tokens);
  return { model, scene, overviewPadPx: { ...pad, left: pad.left + SELECTION_NUDGE_MARGIN_PX, right: pad.right + SELECTION_NUDGE_MARGIN_PX } };
}

export function scopedTreePositions(rootId: string, memberIds: ReadonlySet<string>, depthById: ReadonlyMap<string, number>, pitch: number): Map<string, Point> {
  const columns = new Map<number, string[]>();
  for (const id of memberIds) {
    if (id === rootId) continue;
    const depth = depthById.get(id) ?? 1;
    const column = columns.get(depth) ?? [];
    column.push(id); columns.set(depth, column);
  }
  const positions = new Map<string, Point>([[rootId, { x: 0, y: 0 }]]);
  for (const [depth, ids] of columns) {
    ids.sort();
    ids.forEach((id, row) => positions.set(id, { x: depth * pitch * 10, y: (row - (ids.length - 1) / 2) * pitch * 2 }));
  }
  return positions;
}
