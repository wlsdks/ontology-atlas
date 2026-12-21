import { describe, expect, it } from 'vitest';
import { RUN_CLOCK_SPAN_S, SILHOUETTE_COLUMN_PX, clockX, laneMarksOf, liveSpellStartMs, silhouetteOf, silhouettePath, spellsOf } from './clock-lanes';

const NOW = 1_795_300_000_000;
const S = 1000;
const MIN = 60 * S;

describe('clockX', () => {
  it('is linear over the 15 minutes, now at the right edge', () => {
    for (const width of [400, 518, 1200]) {
      expect(clockX(NOW, NOW, width)).toBe(width);
      expect(clockX(NOW - RUN_CLOCK_SPAN_S * S, NOW, width)).toBe(0);
      expect(clockX(NOW - 5 * MIN, NOW, width)).toBeCloseTo((width * 2) / 3);
      expect(clockX(NOW - 10 * MIN, NOW, width)).toBeCloseTo(width / 3);
      // Equal times apart are equal widths apart anywhere on the clock.
      const step = clockX(NOW - 100 * S, NOW, width) - clockX(NOW - 200 * S, NOW, width);
      expect(clockX(NOW - 700 * S, NOW, width) - clockX(NOW - 800 * S, NOW, width)).toBeCloseTo(step);
    }
  });

  it('enters a time before the clock at the left edge and keeps a later one at now', () => {
    expect(clockX(NOW - 26 * 60 * MIN, NOW, 600)).toBe(0);
    expect(clockX(NOW + MIN, NOW, 600)).toBe(600);
  });

  it('puts a mark at time t at the same x in every lane', () => {
    const at = NOW - 3 * MIN;
    const lead = laneMarksOf({ steps: [{ startedAtMs: at, endedAtMs: at + 10 * S }], startedAtMs: NOW - 20 * MIN }, NOW, 600);
    const sub = laneMarksOf({ steps: [{ startedAtMs: at, endedAtMs: at + 40 * S }], startedAtMs: NOW - 4 * MIN }, NOW, 600);
    expect(lead.marks[0].x0).toBeCloseTo(sub.marks[0].x0);
    expect(lead.marks[0].x0).toBeCloseTo(clockX(at, NOW, 600));
  });
});

describe('laneMarksOf', () => {
  it('draws finished steps as ticks, the running spell as its live run, and the life line', () => {
    const lane = laneMarksOf(
      {
        steps: [
          { startedAtMs: NOW - 8 * MIN, endedAtMs: NOW - 8 * MIN + 200, failed: true },
          { startedAtMs: NOW - 50 * S, endedAtMs: NOW - 40 * S },
          { startedAtMs: NOW - 30 * S, endedAtMs: null },
        ],
        startedAtMs: NOW - 40 * MIN,
        cpuAtMs: [NOW - 5 * S],
        fileAtMs: [NOW - 70 * S],
      },
      NOW,
      900,
    );
    expect(lane.marks.map(mark => [mark.kind, mark.atMs])).toEqual([
      ['step', NOW - 8 * MIN],
      ['file', NOW - 70 * S],
      ['step', NOW - 50 * S],
      ['cpu', NOW - 5 * S],
    ]);
    expect(lane.marks[0]).toMatchObject({ failed: true });
    expect(lane.marks[0].x1 - lane.marks[0].x0).toBeGreaterThanOrEqual(2);
    // The step that ended 10 s before the running one began is part of its spell.
    expect(lane.live).toMatchObject({ atMs: NOW - 50 * S, x1: 900 });
    expect(lane.life).toEqual({ x0: 0, x1: 900, entersFromLeft: true });
  });

  it('cuts a stopped lane where it stopped and draws its open step as a mark', () => {
    const lane = laneMarksOf({ steps: [{ startedAtMs: NOW - 5 * MIN, endedAtMs: null }], startedAtMs: NOW - 6 * MIN, stoppedAtMs: NOW - 2 * MIN }, NOW, 900);
    expect(lane.live).toBeNull();
    expect(lane.marks).toHaveLength(1);
    expect(lane.marks[0].x1).toBeCloseTo(clockX(NOW - 2 * MIN, NOW, 900));
    expect(lane.life?.x1).toBeCloseTo(clockX(NOW - 2 * MIN, NOW, 900));
  });

  it('starts no live run once the last step ended', () => {
    expect(liveSpellStartMs([{ startedAtMs: NOW - 10 * S, endedAtMs: NOW - 5 * S }], NOW)).toBeNull();
  });
});

describe('silhouetteOf', () => {
  it('merges steps under 20 s apart into one spell', () => {
    expect(
      spellsOf(
        [
          { startedAtMs: 0, endedAtMs: 10 * S },
          { startedAtMs: 29 * S, endedAtMs: 40 * S },
          { startedAtMs: 61 * S, endedAtMs: 70 * S },
        ],
        NOW,
      ),
    ).toEqual([
      [0, 40 * S],
      [61 * S, 70 * S],
    ]);
  });

  it('takes a column every 4 px and is empty with no hand busy', () => {
    expect(silhouetteOf([{ steps: [], aliveFromMs: null, aliveToMs: null }], NOW, 400, 29)).toEqual([]);
    const columns = silhouetteOf([{ steps: [{ startedAtMs: NOW - MIN, endedAtMs: null }], aliveFromMs: null, aliveToMs: null }], NOW, 400, 29);
    expect(columns).toHaveLength(400 / SILHOUETTE_COLUMN_PX + 1);
    expect(columns[1].x - columns[0].x).toBe(SILHOUETTE_COLUMN_PX);
  });

  it('heights by the square root of the share of hands at work', () => {
    const busy = { steps: [{ startedAtMs: NOW - 14 * MIN, endedAtMs: null }], aliveFromMs: NOW - 15 * MIN, aliveToMs: null };
    const idle = { steps: [], aliveFromMs: NOW - 15 * MIN, aliveToMs: null };
    const columns = silhouetteOf([busy, idle, idle, idle], NOW, 900, 32);
    // One hand of four at work, far from either end: 32 * sqrt(1/4).
    expect(columns[100].height).toBeCloseTo(16);
    const all = silhouetteOf([busy, busy, busy, busy], NOW, 900, 32);
    expect(all[100].height).toBeCloseTo(32);
  });

  it('smooths a busy column over two neighbours either side and leaves an idle column idle', () => {
    // A 4 s spell in a 900 px clock: one busy column of the spell itself, then 20 s of afterglow.
    const at = NOW - 450 * S;
    const columns = silhouetteOf(
      [
        { steps: [{ startedAtMs: at, endedAtMs: at + 4 * S }], aliveFromMs: NOW - 15 * MIN, aliveToMs: null },
        { steps: [], aliveFromMs: NOW - 15 * MIN, aliveToMs: null },
      ],
      NOW,
      900,
      10,
    );
    const busy = columns.map((column, index) => [index, column.height] as const).filter(([, height]) => height > 0);
    // Busy from the spell's start to 20 s after its end: columns 450/4 to 474/4.
    expect(busy.map(([index]) => index)).toEqual([113, 114, 115, 116, 117, 118]);
    // The first busy column averages itself with two idle columns before it and two busy after: 3 of 5.
    expect(busy[0][1]).toBeCloseTo(10 * Math.sqrt(3 / 5 / 2));
    // A middle column has five busy neighbours: one hand of two.
    expect(busy[2][1]).toBeCloseTo(10 * Math.sqrt(1 / 2));
    expect(columns[112].height).toBe(0);
    expect(columns[119].height).toBe(0);
  });

  it('cuts a stopped lead where it stopped', () => {
    const columns = silhouetteOf([{ steps: [{ startedAtMs: NOW - 10 * MIN, endedAtMs: null }], aliveFromMs: NOW - 15 * MIN, aliveToMs: NOW - 5 * MIN }], NOW, 900, 10);
    expect(columns[clockIndex(NOW - 7 * MIN)].height).toBeGreaterThan(0);
    expect(columns[clockIndex(NOW - 3 * MIN)].height).toBe(0);
  });

  it('writes one closed path on the baseline', () => {
    expect(silhouettePath([], 8, 30)).toBe('');
    expect(silhouettePath([{ x: 0, height: 0 }, { x: 4, height: 5 }, { x: 8, height: 0 }], 8, 30)).toBe('M0,30 L0,30 L4,25 L8,30 L8,30 Z');
  });
});

const clockIndex = (atMs: number) => Math.round(clockX(atMs, NOW, 900) / SILHOUETTE_COLUMN_PX);
