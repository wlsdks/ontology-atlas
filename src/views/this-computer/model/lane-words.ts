import type { StepKind } from '@/shared/lib/work-status/tauri-work-status';

import type { Lane } from './lanes';
import type { TimeWindow } from './record';

/** Where the words of a lane stand, in px from its first moment. */

const INSIDE_PAD = 8;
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
  place: 'inside' | 'beside';
}

/** About how wide `text` is in the page's face: Hangul and Han take a whole em, a digit or letter some 0.6. */
export const textWidth = (text: string, emPx: number): number => [...text].reduce((sum, char) => sum + (char > '\u2fff' ? 0.92 : /[ .,·:]/.test(char) ? 0.32 : 0.6), 0) * emPx;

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

/** In its block, else right of it, else left of it, else nowhere; a word never stands over a mark or another word. O(marks^2). */
export function laneWords(lane: Lane, { fromMs, toMs }: TimeWindow, width: number, wordsOf: { kind: (kind: StepKind) => string; commits: (count: number) => string }): LaneWord[] {
  const x = (atMs: number) => (width * (atMs - fromMs)) / (toMs - fromMs);
  const words: LaneWord[] = [];
  const marks = markPlaces(lane, { fromMs, toMs }, width);
  const taken: [from: number, to: number][] = [
    ...lane.blocks.map((block): [number, number] => [x(block.fromMs), x(block.toMs)]),
    ...[...marks.values()].map((at): [number, number] => [at - RING, at + RING]),
  ];
  const place = (key: string, text: string, from: number, to: number) => {
    const wide = textWidth(text, LABEL_PX) + 2 * BESIDE_PAD;
    const failedAt = lane.failures.map((atMs) => marks.get(atMs)!).find((at) => Math.abs(at - to) <= OFF_A_BLOCK);
    const right = (failedAt === undefined ? to : failedAt + RING) + APART;
    for (const at of [right, from - APART - wide]) {
      if (at < 0 || at + wide > width || taken.some(([start, end]) => at < end && at + wide > start)) continue;
      taken.push([at, at + wide]);
      words.push({ key, text, x: at, place: 'beside' });
      return;
    }
  };
  for (const { key, kind, ...block } of lane.blocks) {
    const text = wordsOf.kind(kind);
    if (textWidth(text, LABEL_PX) + 2 * INSIDE_PAD <= x(block.toMs) - x(block.fromMs)) words.push({ key, text, x: x(block.fromMs) + INSIDE_PAD, place: 'inside' });
    else place(key, text, x(block.fromMs), x(block.toMs));
  }
  for (const { atMs, count } of lane.commits) place(`commit:${atMs}`, wordsOf.commits(count), marks.get(atMs)! - RING, marks.get(atMs)! + RING);
  return words;
}
