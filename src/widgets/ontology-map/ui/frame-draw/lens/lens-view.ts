import { easeMotion } from "@/shared/motion/ease";
import { MOTION } from "@/shared/motion/tokens";
import type { LensLineSet } from "./lines/line-set";

/**
 * One concept a map lens counts: its count drawn by its name, and a rank 1 to 5 when it is among the
 * places with the most. `stepFrom` is the count it had before a change the person should see happen
 * (a merged fix): the map steps from it to `count` once.
 */
export interface MapLensMark {
  conceptId: string;
  count: number;
  rank: 1 | 2 | 3 | 4 | 5 | null;
  /** Its rank frames the camera but is not drawn: every ranked place holds the same count. */
  level?: true;
  stepFrom?: number;
}

/** A count stepping from one value to the next, from `at` on the frame clock. */
export interface LensStep {
  from: number;
  to: number;
  at: number;
}

/**
 * The lens as the frames draw it. `on` is whether the lens is asked for; after it closes the last
 * marks stay until the dim has lifted, so the counts leave with it instead of in one frame.
 */
export interface MapLensView {
  on: boolean;
  marks: ReadonlyMap<string, MapLensMark>;
  /** Concepts that carry a rank and so frame the camera when the lens opens. */
  rankedIds: ReadonlySet<string>;
  /**
   * Each counted concept's figures, the most its count shows while it steps: the room its name keeps
   * for the count. The same map while the figures stay, so a replay step that changes no figure
   * count does not place the names again.
   */
  tails: ReadonlyMap<string, number>;
  steps: ReadonlyMap<string, LensStep>;
  /** The counted concept the lens has selected, ringed as the map rings its selection; null for none. */
  selectedId: string | null;
  /** The lines the lens draws between concepts, whose ends are its marks; null for a lens that counts. */
  lines: LensLineSet | null;
  /** The dim's share when it last changed direction, and when. */
  rampFrom: number;
  changedAt: number;
}

/**
 * The dim settles on the settle step of the motion ramp; a count steps on the same. Both are shorter
 * than the frame loop's idle grace, so the activity clock written when the marks arrive keeps the
 * loop drawing until they land.
 */
export const LENS_DIM_MS = MOTION.settle.duration * 1000;
export const LENS_STEP_MS = MOTION.settle.duration * 1000;

/**
 * The next view for the given marks at `now`. `null` marks close the lens; a closed view whose dim
 * has lifted is dropped. An empty list opens the lens with nothing counted: nothing dims. O(marks).
 */
export function nextLensView(previous: MapLensView | null, marks: readonly MapLensMark[] | null, now: number, reducedMotion: boolean): MapLensView | null {
  const live = previous !== null && (previous.on || lensRamp(previous, now, reducedMotion) > 0) ? previous : null;
  if (marks === null) {
    if (live === null || !live.on) return live;
    return { ...live, on: false, rampFrom: lensRamp(live, now, reducedMotion), changedAt: now };
  }
  const byId = new Map<string, MapLensMark>();
  const rankedIds = new Set<string>();
  const steps = new Map<string, LensStep>();
  const tails = new Map<string, number>();
  for (const mark of marks) {
    byId.set(mark.conceptId, mark);
    if (mark.rank !== null) rankedIds.add(mark.conceptId);
    const most = Math.max(mark.count, mark.stepFrom ?? 0);
    if (most > 0) tails.set(mark.conceptId, String(Math.floor(most)).length);
    if (mark.stepFrom === undefined || mark.stepFrom === mark.count) continue;
    const running = live?.steps.get(mark.conceptId);
    steps.set(mark.conceptId, running && running.from === mark.stepFrom && running.to === mark.count ? running : { from: mark.stepFrom, to: mark.count, at: now });
  }
  const opening = live === null || !live.on;
  return {
    on: true, marks: byId, rankedIds, steps, selectedId: live?.selectedId ?? null, lines: null,
    tails: live !== null && sameFigures(live.tails, tails) ? live.tails : tails,
    rampFrom: opening ? (live === null ? 0 : lensRamp(live, now, reducedMotion)) : live.rampFrom,
    changedAt: opening ? now : live.changedAt,
  };
}

/** The view with `selectedId` selected; the same view when it already is. O(1). */
export function withLensSelection(view: MapLensView | null, selectedId: string | null): MapLensView | null {
  return view === null || view.selectedId === selectedId ? view : { ...view, selectedId };
}

function sameFigures(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, figures] of a) if (b.get(id) !== figures) return false;
  return true;
}

/** How far the lens has arrived: 0 closed, 1 open. Reduced motion arrives at once. O(1). */
export function lensRamp(view: MapLensView, now: number, reducedMotion: boolean): number {
  const target = view.on ? 1 : 0;
  if (reducedMotion) return target;
  const t = Math.min(1, Math.max(0, (now - view.changedAt) / LENS_DIM_MS));
  return view.rampFrom + (target - view.rampFrom) * easeMotion(t);
}

/**
 * The ink a concept keeps under the lens: full when counted, `restAlpha` of it when not, on the
 * lens's ramp. A line's end is lit too, or what is drawn for it. With nothing counted nothing dims. O(1).
 */
export function lensInkOf(view: MapLensView, ramp: number, restAlpha: number, id: string): number {
  if (view.marks.size === 0 || view.marks.has(id) || view.lines?.stands.has(id) === true) return 1;
  return 1 - ramp * (1 - restAlpha);
}

/** How far a count has stepped: 0 shows `from`, 1 shows `to`. Reduced motion swaps at once. O(1). */
export function stepProgress(step: LensStep, now: number, reducedMotion: boolean): number {
  if (reducedMotion) return 1;
  return easeMotion(Math.min(1, Math.max(0, (now - step.at) / LENS_STEP_MS)));
}
