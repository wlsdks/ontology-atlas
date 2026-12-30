import { describe, expect, it } from 'vitest';

import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { frameOf, placeBands, placePlates, placeTiles, PLATE_HEIGHT, timeLabelsOf, xOf, yOf } from './timeline-layout';
import type { Moment, Peak } from './timeline-series';
import type { SessionStep } from '../../model/steps';

const window = { fromMs: 0, toMs: 900_000 };
const frame = frameOf(1088, 808, 4, 'computer');
const x = xOf(frame, window);
const y = yOf(frame, 18);
const moment = (atS: number, value: number, parts: number[] = []): Moment => ({ atMs: atS * 1000, value, parts });

it('stands as the approved picture at 1440 by 900 does', () => {
  expect(frame).toMatchObject({ left: 20, right: 1028, top: 88, lanesTop: frame.foot + 12, usesFoot: 768 });
  expect(frameOf(1088, 808, 4, 'off').foot).toBe(frameOf(1088, 808, 4, 'off').top);
  expect(timeLabelsOf({ ...window, minutes: 15, growing: false })).toEqual([0, 300_000, 600_000, 900_000]);
  expect(timeLabelsOf({ fromMs: 0, toMs: 40_000, minutes: 5, growing: true })).toEqual([0, 20_000, 40_000]);
});

describe('bands', () => {
  const band = (from: number, to: number | null): SessionStep => ({ session: sessionOf(1), subagent: null, asked: false, step: { startedAtMs: from * 1000, endedAtMs: to === null ? null : to * 1000 } as SessionStep['step'] });
  it('carry their words to the right, or to the left where the right has no room, and share a lane only apart', () => {
    const placed = placeBands([{ band: band(-60, 100), wordsWidth: 200 }, { band: band(200, 300), wordsWidth: 200 }, { band: band(600, 640), wordsWidth: 100 }, { band: band(800, null), wordsWidth: 100 }], frame, window);
    expect(placed.map(({ lane, words }) => [lane, words.side])).toEqual([[0, 'right'], [1, 'right'], [0, 'right'], [1, 'left']]);
    expect(placed[0]!.from).toBe(frame.left);
    expect(placed.at(-1)!.to).toBe(frame.right);
  });
  it('carry their words on the bar where neither side has room for a command', () => {
    const [placed] = placeBands([{ band: band(-60, null), wordsWidth: 300 }], frame, window);
    expect(placed!.words).toEqual({ left: frame.left + 12, width: 300, side: 'over' });
  });
  it('give the words only the room there is', () => {
    const [placed] = placeBands([{ band: band(100, 890), wordsWidth: 400 }], frame, window);
    expect(placed!.words.left).toBe(frame.left);
    expect(placed!.words.left + placed!.words.width).toBeLessThan(placed!.from);
  });
});

describe('plates', () => {
  const peak = (at: Moment, high = false): Peak => ({ moment: at, high });
  const place = (line: Moment[], plates: { peak: Peak; whole: number; bare: number }[]) => placePlates(plates, line, frame, x, y);

  it('drop the command before the plate, and never cover the line', () => {
    const line = [moment(0, 1), moment(300, 1), moment(304, 17), moment(308, 1), moment(450, 8), moment(600, 1), moment(604, 17.5), moment(608, 1), moment(900, 1)];
    const placed = place(line, [{ peak: peak(line[6]!, true), whole: 300, bare: 60 }, { peak: peak(line[4]!), whole: 500, bare: 60 }]);
    expect(placed.map(({ whole }) => whole)).toEqual([true, false]);
    for (const { left, top, width } of placed) {
      const under = line.filter(({ atMs }) => x(atMs) >= left && x(atMs) <= left + width);
      expect(Math.min(...under.map(({ value }) => y(value)))).toBeGreaterThan(top + PLATE_HEIGHT);
    }
  });

  it('see the line between two samples', () => {
    const line = [moment(0, 0), moment(445, 0), moment(450, 5), moment(455, 0), moment(460, 0), moment(470, 18), moment(480, 18), moment(490, 0), moment(900, 0)];
    const [placed] = place(line, [{ peak: peak(line[2]!), whole: 60, bare: 60 }]);
    expect(placed!.left + placed!.width).toBeLessThan(x(468_000));
  });

  it('keep clear of each other and of the edges, and only the high stands without room', () => {
    const flat = [moment(0, 17.9), moment(450, 18), moment(900, 17.9)];
    const both = place(flat, [{ peak: peak(flat[1]!, true), whole: 2000, bare: 2000 }, { peak: peak(flat[0]!), whole: 2000, bare: 2000 }]);
    expect(both).toHaveLength(1);
    const line = [moment(0, 0), moment(890, 9), moment(895, 9), moment(900, 0)];
    const [first, second] = place(line, [{ peak: peak(line[1]!, true), whole: 200, bare: 60 }, { peak: peak(line[2]!), whole: 200, bare: 60 }]);
    expect(first!.left + first!.width).toBeLessThanOrEqual(frame.right);
    expect(second === undefined || Math.abs(second.top - first!.top) > PLATE_HEIGHT || second.left > first!.left + first!.width || first!.left > second.left + second.width).toBe(true);
  });
});

describe('numbers in the areas', () => {
  const run = Array.from({ length: 181 }, (_, index) => moment(index * 5, 10, [index > 90 ? 6 : 3, index === 20 ? 8 : 0.2]));
  it('stand once each, where the area is thickest and wide enough, off the crosshair', () => {
    const [tile, ...more] = placeTiles([run], 2, x, y, null);
    expect(more).toEqual([]);
    expect(tile!.index).toBe(0);
    expect(tile!.x).toBeGreaterThan(x(450_000));
    expect(Math.abs(placeTiles([run], 2, x, y, tile!.x)[0]!.x - tile!.x)).toBeGreaterThanOrEqual(14);
  });
});
