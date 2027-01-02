import type { StepKind } from '@/shared/lib/work-status/tauri-work-status';

import type { Lane } from './lanes';
import type { TimeWindow } from './record';

/** Where the words of a lane stand, in px from its first moment. */

const INSIDE_PAD = 8;
/** The least of it, for a word that has no other place. */
const LEAST_INSIDE_PAD = 4;
const BESIDE_PAD = 4;
const RING = 5;
const APART = 5;
/** From a block's edge to the middle of a mark beside it: half a mark, and the ring of the lane's ground on both. */
const OFF_A_BLOCK = 9;
/** The least of it, between two blocks that stand close. */
const LEAST_OFF_A_BLOCK = 7;

export interface LaneWord {
  key: string;
  text: string;
  x: number;
  /** `onWait`: in a block of waiting, which is grey. */
  place: 'inside' | 'onWait' | 'beside';
}

/** About how wide `text` is in the page's face: Han and kana take a whole em, Hangul less, a digit or letter some 0.6. */
export const textWidth = (text: string, emPx: number): number => [...text].reduce((sum, char) => sum + (char >= '\uac00' && char <= '\ud7a3' ? 0.87 : char > '\u2fff' ? 1 : /[ .,·:]/.test(char) ? 0.32 : 0.6), 0) * emPx;

const NAME_FROM = 12;
const WORDS_APART = 16;
const OFF_THE_LINE = 6;
/** Where the words of a chart's high stand beside its line at `x`, clear of the name in the chart's corner; without the room for both, the name goes. */
export function highPlace(x: number, width: number, nameWidth: number, wordsWidth: number): { left: number; hidesName: boolean } {
  const nameEnd = NAME_FROM + nameWidth + WORDS_APART;
  const before = x - OFF_THE_LINE - wordsWidth;
  if (before >= nameEnd) return { left: before, hidesName: false };
  const after = Math.max(x + OFF_THE_LINE, nameEnd);
  if (after + wordsWidth <= width) return { left: after, hidesName: false };
  return { left: before >= OFF_THE_LINE ? before : x + OFF_THE_LINE, hidesName: true };
}

const LABEL_PX = 11.5;

/** Where the marks of commits and failures stand: one that would lie on the edge of a block stands in the gap beside it. O(marks x blocks). */
export function markPlaces(lane: Lane, { fromMs, toMs }: TimeWindow, width: number): Map<number, number> {
  const x = (atMs: number) => (width * (atMs - fromMs)) / (toMs - fromMs);
  const blocks = lane.blocks.map((block) => [x(block.fromMs), x(block.toMs)] as const);
  const isFree = (at: number) => at >= RING && at <= width - RING && blocks.every(([start, end]) => at <= start - LEAST_OFF_A_BLOCK || at >= end + LEAST_OFF_A_BLOCK);
  /** Beside the edge, or halfway to the next block where that one is nearer than a mark is wide. */
  const before = (start: number) => Math.max(start - OFF_A_BLOCK, (start + Math.max(-Infinity, ...blocks.map(([, end]) => end).filter((end) => end <= start))) / 2);
  const after = (end: number) => Math.min(end + OFF_A_BLOCK, (end + Math.min(Infinity, ...blocks.map(([start]) => start).filter((start) => start >= end))) / 2);
  return new Map([...lane.commits.map(({ atMs }) => atMs), ...lane.failures].map((atMs) => {
    const at = x(atMs);
    const beside = blocks.flatMap(([start, end]) => [start, end].filter((edge) => Math.abs(at - edge) < OFF_A_BLOCK).map((edge) => (edge === start ? before(start) : after(end))));
    return [atMs, beside.filter(isFree).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0] ?? at];
  }));
}

/** Nearer than this to now, the line of the high would stand on what runs. */
const LINE_OFF_NOW = 24;

/** Whether a line from the moment `atMs` may run down past the lanes `over` the one it means: not beside now, and through no block of theirs. */
export const leadsPast = (over: readonly (Lane | undefined)[], atMs: number, { fromMs, toMs }: TimeWindow, width: number): boolean =>
  (width * (toMs - atMs)) / (toMs - fromMs) >= LINE_OFF_NOW && over.every((lane) => lane === undefined || lane.blocks.every((block) => atMs < block.fromMs || atMs > block.toMs));

/** In its block, else right of it, else left of it, else in its block with less room, else nowhere; a word never stands over a mark or another word. O(marks^2). */
export function laneWords(lane: Lane, { fromMs, toMs }: TimeWindow, width: number, wordsOf: { kind: (kind: StepKind) => string; commits: (count: number) => string; failed: string }): LaneWord[] {
  const x = (atMs: number) => (width * (atMs - fromMs)) / (toMs - fromMs);
  const words: LaneWord[] = [];
  const marks = markPlaces(lane, { fromMs, toMs }, width);
  const taken: [from: number, to: number][] = [
    ...lane.blocks.map((block): [number, number] => [x(block.fromMs), x(block.toMs)]),
    ...[...marks.values()].map((at): [number, number] => [at - RING, at + RING]),
  ];
  const place = (key: string, text: string, from: number, to: number): boolean => {
    const wide = textWidth(text, LABEL_PX) + 2 * BESIDE_PAD;
    const failedAt = lane.failures.map((atMs) => marks.get(atMs)!).find((at) => Math.abs(at - to) <= OFF_A_BLOCK);
    const right = (failedAt === undefined ? to : failedAt + RING) + APART;
    for (const at of [right, from - APART - wide]) {
      if (at < 0 || at + wide > width || taken.some(([start, end]) => at < end && at + wide > start)) continue;
      taken.push([at, at + wide]);
      words.push({ key, text, x: at, place: 'beside' });
      return true;
    }
    return false;
  };
  for (const { key, kind, isWait, isNamed, ...block } of lane.blocks) {
    if (!isNamed) continue;
    const inside = isWait ? 'onWait' : 'inside';
    const text = wordsOf.kind(kind);
    const [from, to] = [x(block.fromMs), x(block.toMs)];
    const spare = to - from - textWidth(text, LABEL_PX);
    if (spare >= 2 * INSIDE_PAD) words.push({ key, text, x: from + INSIDE_PAD, place: inside });
    else if (!place(key, text, from, to) && spare >= 2 * LEAST_INSIDE_PAD) words.push({ key, text, x: from + spare / 2, place: inside });
  }
  for (const { atMs, count } of lane.commits) place(`commit:${atMs}`, wordsOf.commits(count), marks.get(atMs)! - RING, marks.get(atMs)! + RING);
  for (const atMs of lane.failures) place(`failure:${atMs}`, wordsOf.failed, marks.get(atMs)! - RING, marks.get(atMs)! + RING);
  return words;
}
