import { SELECTION_NUDGE_MARGIN_PX } from "../../../model/camera/flat-selection-camera";
import { dialOverviewPad } from '../../../dial/fit';
import type { DialWorld, BranchDialInput, Point } from '../../../dial/dial-shapes';
import type { BranchDrawing } from './branch-model';

/** The dial of one branch, with the room its names take round it. O(clusters). */
export function scopedBranches({ model, scene }: NonNullable<BranchDrawing["dial"]>, input: BranchDialInput): DialWorld {
  const pad = dialOverviewPad(scene, model, input.labels, input.measureText, input.tokens);
  return { model, scene, overviewPadPx: { ...pad, left: pad.left + SELECTION_NUDGE_MARGIN_PX, right: pad.right + SELECTION_NUDGE_MARGIN_PX } };
}

/** A branch without a domain: a column for each depth, its concepts by id. O(n log n). */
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
