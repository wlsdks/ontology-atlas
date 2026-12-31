import { between, clamp, mix, smooth, unsmooth } from '../../../../lib/scene/easing';
import type { SlipLine } from './slip-lines';

/** How much of the slip stands out of the slot before anything is printed. */
const ALREADY_OUT = 52;
const FIRST_LINE_MS = 430;

export interface Printing {
  /** When the last line is out, in milliseconds. */
  doneMs: number;
  /** How much of the slip is out of the slot at an instant. */
  lengthAt(ms: number): number;
  /** When that much of it is out: `lengthAt` read backwards, so a finger can pull at its own pace. */
  msAt(length: number): number;
}

/** The printer pushes each line out by its own height, a beat apart. */
export function printing(lines: readonly Pick<SlipLine, 'height' | 'pause'>[]): Printing {
  const pushes: { start: number; end: number; height: number }[] = [];
  let start = FIRST_LINE_MS;
  let seen = 0;
  for (const { height, pause } of lines) {
    const hidden = height - Math.min(height, Math.max(0, ALREADY_OUT - seen));
    seen += height;
    if (hidden === 0) continue;
    const end = start + 24 + hidden * 1.75;
    pushes.push({ start, end, height: hidden });
    start = end + pause * 0.62;
  }
  return {
    doneMs: start,
    lengthAt: (ms) => pushes.reduce((length, push) => length + push.height * smooth(between(ms, push.start, push.end)), ALREADY_OUT),
    msAt(length) {
      let out = ALREADY_OUT;
      for (const push of pushes) {
        if (out + push.height >= length) return mix(push.start, push.end, unsmooth(clamp((length - out) / push.height)));
        out += push.height;
      }
      return start;
    },
  };
}
