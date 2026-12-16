import { MARK_STEP_MAX_MS } from "../../../flat-graph/frame/state";
import { ARRIVAL_STEP_MS, FLAT_MOTION, inkToward } from "../../../flat-graph/motion";
import type { CaptionSeat, DrawnRelationCaption, PlacedRelationCaption } from "../../../render/relation-captions";

/** The seat a caption took and when, and its ink there as of the frame at `at`. */
interface TakenSeat { seat: CaptionSeat; since: number; ink: number; at: number }

/** A caption comes in once its seat has stayed clear this long, so one a passing mark takes again never flashes. */
const SEAT_CLEAR_MS = FLAT_MOTION.riseMs;

/**
 * The seats the last Flat frame's captions took, so each holds its own, and their ink, so one that
 * changes seat fades out where it stood and in where it goes, on the clock the names fade by.
 */
export class CaptionMemory {
  private frames = 0;
  private before = new Map<string, TakenSeat>();
  private taken = new Map<string, TakenSeat>();

  /** Starts a frame. A frame that draws no caption leaves no seat to hold. */
  beginFrame(): void {
    const reused = this.before;
    this.before = this.taken;
    this.taken = reused;
    this.taken.clear();
    this.frames += 1;
  }

  seatOf(edgeId: string): CaptionSeat | undefined {
    return this.before.get(edgeId)?.seat;
  }

  /**
   * This frame's captions with their ink, and whether one is still changing. Reduced motion and the
   * map's first frame draw each whole at once. O(placed).
   */
  step(placed: readonly PlacedRelationCaption[], now: number, reducedMotion: boolean): { captions: DrawnRelationCaption[]; moving: boolean } {
    const captions: DrawnRelationCaption[] = [];
    let moving = false;
    for (const caption of placed) {
      const was = this.before.get(caption.edgeId);
      const atOnce = reducedMotion || this.frames === 1;
      const since = was?.since ?? now;
      const from = was?.ink ?? 0;
      const target = !caption.leaving && (atOnce || from > 0 || now - since >= SEAT_CLEAR_MS) ? 1 : 0;
      const stepMs = was && from > 0 ? Math.min(Math.max(0, now - was.at), MARK_STEP_MAX_MS) : ARRIVAL_STEP_MS;
      const ink = atOnce ? target : inkToward(from, target, stepMs);
      if (ink < 1) moving = true;
      // One that has faded out gives up its seat and looks for another in the next frame.
      if (caption.leaving && ink === 0) continue;
      this.taken.set(caption.edgeId, { seat: caption.seat, since, ink, at: now });
      if (ink > 0) captions.push({ ...caption, ink });
    }
    return { captions, moving };
  }
}
