import type { Point } from "../../dial/dial-shapes";
import { bowPastHubs, bowThroughGap, gapPastHubs, type HubBlock, type LineGap } from "../line-bow";

/** A line's bow and gap, and where the line stood about the first project when each was worked out. */
interface KeptBow { read: number; at: Float64Array; bow: number; gapRead: number; gapAt: Float64Array; gap: LineGap }

/** Under any difference on screen, over the 1e-5 px of rounding that a frame leaves in the same place on a wide map. */
const SAME_PX = 1e-3;
/** What a project's block is compared by: its place about the first one, and its extents. */
const FIELDS = 5;

/** How the two costs of a bow are met; a test counts them. */
export const BOW_WORK = { gap: gapPastHubs, bow: bowThroughGap };

/**
 * The bows of the lines past several projects, kept between frames. While the camera stands still or
 * pans, no line and no project moves about another, so no bow is worked out again; while it zooms,
 * only the bow is, inside the gap chosen at the least zoom, which no zoom changes.
 */
export class LineBows {
  private readonly kept = new Map<string, KeptBow>();
  private hubs: readonly HubBlock[] = [];
  private readonly shape: number[] = [];
  private readonly floorShape: number[] = [];
  private read = 0;
  private gapRead = 0;
  private bow = 0;
  private floorShare = 1;
  private readonly work: typeof BOW_WORK;

  constructor(work: typeof BOW_WORK = BOW_WORK) {
    this.work = work;
  }

  /** The projects as this frame draws them, before any line asks. `floorShare` is the least zoom as a share of this one. O(projects). */
  see(hubs: readonly HubBlock[], bow: number, floorShare: number): void {
    this.hubs = hubs;
    this.floorShare = floorShare;
    if (hubs.length < 2) {
      this.bow = bow;
      return;
    }
    if (written(this.shape, hubs, 1, false) || bow !== this.bow) this.read += 1;
    if (written(this.floorShape, hubs, floorShare, true) || bow !== this.bow) this.gapRead += 1;
    this.bow = bow;
  }

  /** The bow of the line `key` from `from` to `to`, in screen px. O(1) while nothing it depends on moved, O(near projects) while the map zooms, else O(projects). */
  of(key: string, from: Point, to: Point): number {
    const { hubs, bow, floorShare } = this;
    if (hubs.length < 2) return bowPastHubs(from, to, 1, hubs, bow, floorShare);
    let line = this.kept.get(key);
    if (!line) this.kept.set(key, (line = { read: 0, at: new Float64Array(4), bow, gapRead: 0, gapAt: new Float64Array(4), gap: { side: bow, near: [] } }));
    const x = from.x - hubs[0]!.at.x;
    const y = from.y - hubs[0]!.at.y;
    const moved = movedTo(line.at, x, y, to.x - from.x, to.y - from.y, 1);
    if (movedTo(line.gapAt, x, y, to.x - from.x, to.y - from.y, floorShare) || line.gapRead !== this.gapRead) {
      this.work.gap(from, to, floorShare, hubs, bow, line.gap);
      line.gapRead = this.gapRead;
    } else if (!moved && line.read === this.read) return line.bow;
    line.bow = this.work.bow(from, to, 1, hubs, bow, line.gap);
    line.read = this.read;
    return line.bow;
  }
}

/** Writes the blocks at `share` of this frame's scale into `shape`, and says whether any of it changed. O(projects). */
function written(shape: number[], hubs: readonly HubBlock[], share: number, atLeastZoom: boolean): boolean {
  const first = hubs[0]!.at;
  let changed = hubs.length * FIELDS !== shape.length;
  const put = (at: number, value: number) => {
    if (at < shape.length && Math.abs(shape[at]! - value) < SAME_PX) return;
    shape[at] = value;
    changed = true;
  };
  for (let i = 0; i < hubs.length; i += 1) {
    const { at, halfWidthPx, upPx, downPx, gainedPx = 0 } = hubs[i]!;
    const gained = atLeastZoom ? gainedPx : 0;
    put(i * FIELDS, (at.x - first.x) * share);
    put(i * FIELDS + 1, (at.y - first.y) * share);
    put(i * FIELDS + 2, halfWidthPx);
    put(i * FIELDS + 3, upPx - gained);
    put(i * FIELDS + 4, downPx - gained);
  }
  shape.length = hubs.length * FIELDS;
  return changed;
}

/** Writes a line at `share` of this frame's scale into `at`, and says whether it stood elsewhere. O(1), allocates nothing. */
function movedTo(at: Float64Array, x: number, y: number, dx: number, dy: number, share: number): boolean {
  if (Math.abs(at[0]! - x * share) < SAME_PX && Math.abs(at[1]! - y * share) < SAME_PX && Math.abs(at[2]! - dx * share) < SAME_PX && Math.abs(at[3]! - dy * share) < SAME_PX) return false;
  at[0] = x * share;
  at[1] = y * share;
  at[2] = dx * share;
  at[3] = dy * share;
  return true;
}
