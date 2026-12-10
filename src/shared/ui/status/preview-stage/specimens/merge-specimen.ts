import { BEAT, PREVIEW_SPRING, type PreviewTimeline } from '../preview-clock';

export type MergeConcept = 'payment' | 'stock' | 'coupon' | 'offMap';

/** The sample day's concepts, left to right; `offMap` gathers merges whose code no concept names. */
export const MERGE_CONCEPTS: readonly MergeConcept[] = ['payment', 'stock', 'coupon', 'offMap'];

/** The sample day: each merge's minute of the day and the concepts its files touched. */
const SAMPLE_DAY: readonly (readonly [time: string, touched: readonly MergeConcept[]])[] = [
  ['09:45', ['payment']], ['10:00', ['payment']], ['10:15', ['payment']], ['10:50', ['payment']], ['11:20', ['stock']],
  ['11:40', ['stock']], ['13:30', ['stock', 'coupon']], ['14:10', ['coupon']], ['14:50', ['coupon']], ['16:30', ['coupon']],
  ['16:45', ['offMap']], ['17:00', ['offMap']], ['19:20', ['offMap']], ['21:05', ['offMap']],
];

/** The sample day: each merge's minute of the day and the concepts its files touched. */
export const MERGES: readonly { minute: number; touched: readonly MergeConcept[] }[] = SAMPLE_DAY.map(([time, touched]) => {
  const [hours, minutes] = time.split(':').map(Number);
  return { minute: hours * 60 + minutes, touched };
});

const DAY_FROM_MINUTE = 8 * 60;
const DAY_TO_MINUTE = 22 * 60;
export const HOUR_MARKS: readonly number[] = [9, 12, 15, 18, 21];

/** Vertical layout in px from the plate's top: the count, the concepts, the lines, the day. */
export const MERGE_Y = {
  conceptName: 48,
  mark: 104,
  markRadius: 5.5,
  tickTop: 164,
  axis: 180,
  hourLabel: 188,
  height: 204,
} as const;

/** Where a minute of the sample day sits across the plate, as a fraction of its width. */
export const dayFraction = (minute: number): number => (minute - DAY_FROM_MINUTE) / (DAY_TO_MINUTE - DAY_FROM_MINUTE);
/** The widest concept label (name over its caption) the plate keeps room for, and the air between two. */
const CONCEPT_LABEL_PX = 112;
const CONCEPT_GAP_PX = 16;

function median(values: readonly number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

/**
 * Each concept's centre in px: over the median time of the merges that touched it, so its lines rise
 * nearly straight and seldom cross; then pushed apart left to right and back so no two labels come
 * within `CONCEPT_GAP_PX`. Where they cannot fit, the quarter centres. O(n log n) in concepts.
 */
export function conceptXs(widthPx: number): Record<MergeConcept, number> {
  const half = CONCEPT_LABEL_PX / 2;
  const step = CONCEPT_LABEL_PX + CONCEPT_GAP_PX;
  const quarters = Object.fromEntries(MERGE_CONCEPTS.map((concept, index) => [concept, ((index + 0.5) / MERGE_CONCEPTS.length) * widthPx])) as Record<MergeConcept, number>;
  const wanted = MERGE_CONCEPTS.map(concept => ({
    concept,
    x: dayFraction(median(MERGES.filter(merge => merge.touched.includes(concept)).map(merge => merge.minute))) * widthPx,
  })).sort((a, b) => a.x - b.x);
  for (let i = 0; i < wanted.length; i += 1) wanted[i].x = Math.max(wanted[i].x, half, i > 0 ? wanted[i - 1].x + step : -Infinity);
  for (let i = wanted.length - 1; i >= 0; i -= 1) wanted[i].x = Math.min(wanted[i].x, widthPx - half, i < wanted.length - 1 ? wanted[i + 1].x - step : Infinity);
  const fits = wanted.every((entry, i) => entry.x >= half && (i === 0 || entry.x - wanted[i - 1].x >= step - 0.5));
  if (!fits) return quarters;
  return Object.fromEntries(wanted.map(entry => [entry.concept, entry.x])) as Record<MergeConcept, number>;
}

export interface MergeLink {
  merge: number;
  concept: MergeConcept;
  drawAt: number;
  /** When the line has reached its concept: that concept's count ticks then. */
  landAt: number;
}

export interface MergeScene extends PreviewTimeline {
  ticks: { minute: number; dropAt: number; landAt: number }[];
  links: MergeLink[];
  concepts: { concept: MergeConcept; gatherAt: number; markAt: number; nameAt: number; count: number }[];
  hours: { hour: number; at: number }[];
}

/**
 * The Merge history plate as data. Arrive: the day's axis draws and each merge drops onto it at its
 * own time of day, the day scaled into one `--motion-expressive`, so clusters land as clusters.
 * Assemble: each concept, in the order the day first touched it, draws a line up from every merge
 * that touched it (in merge order) and its mark settles as they arrive. Rest: still.
 */
export function mergeScene(): MergeScene {
  const first = MERGES[0].minute;
  const span = MERGES[MERGES.length - 1].minute - first;
  const dropFrom = 2 * BEAT.fast;
  const ticks = MERGES.map(merge => {
    const dropAt = dropFrom + ((merge.minute - first) / span) * BEAT.expressive;
    return { minute: merge.minute, dropAt, landAt: dropAt + PREVIEW_SPRING.control.landMs };
  });
  const assembleAt = Math.max(...ticks.map(tick => tick.landAt)) + BEAT.fast;
  const order = [...new Set(MERGES.flatMap(merge => merge.touched))];
  const links: MergeLink[] = [];
  const concepts = MERGE_CONCEPTS.map(concept => {
    const gatherAt = assembleAt + order.indexOf(concept) * BEAT.fast;
    const mine = MERGES.flatMap((merge, index) => (merge.touched.includes(concept) ? [index] : []));
    mine.forEach((merge, nth) => {
      const drawAt = gatherAt + nth * BEAT.stagger;
      links.push({ merge, concept, drawAt, landAt: drawAt + BEAT.slow });
    });
    const markAt = gatherAt + BEAT.slow * 0.75;
    return { concept, gatherAt, markAt, nameAt: markAt, count: mine.length };
  });
  const end = Math.max(
    ...links.map(link => link.landAt),
    ...concepts.map(concept => concept.markAt + PREVIEW_SPRING.control.durationMs),
    ...concepts.map(concept => concept.nameAt + BEAT.settle),
  );
  return {
    ticks,
    links,
    concepts,
    hours: HOUR_MARKS.map((hour, index) => ({ hour, at: BEAT.fast + index * BEAT.stagger })),
    end,
  };
}

/** A line from the top of a merge's tick up to its concept's mark, leaving and arriving upright. */
export function linkPath(widthPx: number, minute: number, conceptX: number): string {
  const x1 = Math.round(dayFraction(minute) * widthPx * 10) / 10;
  const x2 = Math.round(conceptX * 10) / 10;
  const y1 = MERGE_Y.tickTop;
  const y2 = MERGE_Y.mark + MERGE_Y.markRadius;
  const mid = (y1 + y2) / 2;
  return `M${x1} ${y1}C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`;
}

/** The one scene every render reads; it depends on nothing but the tokens. */
export const MERGE_SCENE = mergeScene();
