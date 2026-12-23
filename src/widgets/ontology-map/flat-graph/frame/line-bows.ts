import type { Point } from "../../dial/dial-shapes";
import { bowPastHubs, type HubBlock } from "../line-bow";

/** A line's bow, and where the line stood about the first project when it was worked out. */
interface KeptBow { read: number; x: number; y: number; dx: number; dy: number; bow: number }

/** Under any difference on screen, over the rounding a panned camera leaves in the same place. */
const SAME_PX = 1e-6;
/** What a project's block is compared by: its place about the first one, and its extents. */
const FIELDS = 5;

/**
 * The bows of the lines past several projects, kept between frames: while the camera stands still or
 * pans, no line and no project moves about another, so no bow is worked out again. One of them moving,
 * or a zoom, works out anew only what it changes the answer for.
 */
export class LineBows {
  private readonly kept = new Map<string, KeptBow>();
  private hubs: readonly HubBlock[] = [];
  private shape: number[] = [];
  private read = 0;
  private bow = 0;
  private floorShare = 1;

  private readonly work: typeof bowPastHubs;

  /** `work` answers a bow that is not kept. */
  constructor(work: typeof bowPastHubs = bowPastHubs) {
    this.work = work;
  }

  /** The projects as this frame draws them, before any line asks. O(projects). */
  see(hubs: readonly HubBlock[], bow: number, floorShare: number): void {
    const first = hubs[0]?.at;
    let same = hubs.length * FIELDS === this.shape.length && bow === this.bow && Math.abs(floorShare - this.floorShare) < SAME_PX;
    const put = (at: number, value: number) => {
      if (at < this.shape.length && Math.abs(this.shape[at]! - value) < SAME_PX) return;
      this.shape[at] = value;
      same = false;
    };
    for (let i = 0; i < hubs.length; i += 1) {
      const { at, halfWidthPx, upPx, downPx } = hubs[i]!;
      put(i * FIELDS, at.x - first!.x);
      put(i * FIELDS + 1, at.y - first!.y);
      put(i * FIELDS + 2, halfWidthPx);
      put(i * FIELDS + 3, upPx);
      put(i * FIELDS + 4, downPx);
    }
    this.shape.length = hubs.length * FIELDS;
    this.hubs = hubs;
    if (same) return;
    this.read += 1;
    this.bow = bow;
    this.floorShare = floorShare;
  }

  /** The bow of the line `key` from `from` to `to`, in screen px. O(1) while nothing it depends on moved, else `bowPastHubs`. */
  of(key: string, from: Point, to: Point): number {
    if (this.hubs.length < 2) return this.work(from, to, 1, this.hubs, this.bow, this.floorShare);
    const [x, y, dx, dy] = [from.x - this.hubs[0]!.at.x, from.y - this.hubs[0]!.at.y, to.x - from.x, to.y - from.y];
    let line = this.kept.get(key);
    if (line?.read === this.read && Math.abs(line.x - x) < SAME_PX && Math.abs(line.y - y) < SAME_PX && Math.abs(line.dx - dx) < SAME_PX && Math.abs(line.dy - dy) < SAME_PX) return line.bow;
    if (!line) this.kept.set(key, (line = { read: 0, x: 0, y: 0, dx: 0, dy: 0, bow: 0 }));
    line.read = this.read;
    line.x = x;
    line.y = y;
    line.dx = dx;
    line.dy = dy;
    line.bow = this.work(from, to, 1, this.hubs, this.bow, this.floorShare);
    return line.bow;
  }
}
