import { describe, expect, it } from 'vitest';

import type { MeasureReading, MeasureTarget, OrganizationMeasure } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { niceValueRange, placeChartWords, runChartGeometry, strokesClearOfMarks, todayLabelFits, type RunChartBox } from './run-chart';

const BOX: RunChartBox = { width: 400, height: 200, inset: { top: 10, right: 10, bottom: 10, left: 40 }, sameDaySpread: 20 };

const reading = (value: number, when: string, extra: Partial<MeasureReading> = {}): MeasureReading => ({
  value, when, basis: 'seen', by: null, byTitle: null, sample: null, source: 's.md', quote: 'q', baseline: false, ...extra,
});
const target = (value: number, judged: string | null): MeasureTarget => ({
  bound: 'at_most', value, judged, basis: 'written', by: null, byTitle: null, when: '2026-10-01', source: 's.md', quote: 'q',
});
const measure = (readings: MeasureReading[], goal: MeasureTarget | null = null, definitionChanges: string[] = []): OrganizationMeasure => ({
  name: 'days to decide', counted: null, unit: 'days', target: goal, readings, definitionChanges, verdict: { kind: 'not-yet' }, cautions: [],
});

const SIZES = { dotRadius: 9, ringRadius: 13, signRadius: 6, wordHalfWidth: 30, wordAscent: 13, wordDescent: 4 };

describe("the chart's words and disagreement signs", () => {
  /** Every sign of the chart of `values`, all of one day and the first the baseline, stands clear of the word. */
  const placed = (values: number[]) => {
    const readings = values.map((value, index) => reading(value, '2026-12-01', { baseline: index === 0 }));
    const chart = runChartGeometry(measure([...readings, reading(1, '2026-12-20')]), '2026-12-23', { width: 500, height: 240, inset: { top: 40, right: 24, bottom: 30, left: 52 }, sameDaySpread: 22, breathing: { x: 24, y: 12 } });
    const { words, signs } = placeChartWords(chart, SIZES, 0);
    return { chart, line: words.get(0)!, sign: signs[0]! };
  };

  it('never draws a disagreement sign, or another dot, over the word beside the baseline', () => {
    for (const values of [[8, 3], [3, 8], [8, 7.6], [7.6, 8], [5, 6], [6, 5], [5, 5.6, 5.3]]) {
      const { chart, line, sign } = placed(values);
      const [top, bottom] = [line - SIZES.wordAscent, line + SIZES.wordDescent];
      expect(sign.y + SIZES.signRadius <= top || sign.y - SIZES.signRadius >= bottom, `sign over the word for ${values}`).toBe(true);
      for (const dot of chart.dots.slice(1)) {
        const beside = Math.abs(dot.x - chart.dots[0]!.x) >= SIZES.wordHalfWidth + SIZES.dotRadius;
        expect(beside || dot.y + SIZES.dotRadius <= top || dot.y - SIZES.dotRadius >= bottom, `dot over the word for ${values}`).toBe(true);
      }
    }
  });
});

describe('the run chart of a measure', () => {
  it('stretches the value range to hold a target below every reading, and keeps to the readings when the target lies among them', () => {
    const below = runChartGeometry(measure([reading(14, '2026-10-06'), reading(11.2, '2026-12-01')], target(4, null)), '2026-12-05', BOX);
    expect(below.valueRange.low).toBeLessThanOrEqual(4);
    expect(below.valueRange.high).toBeGreaterThanOrEqual(14);
    const among = runChartGeometry(measure([reading(14, '2026-10-06'), reading(2, '2026-12-01')], target(10, null)), '2026-12-05', BOX);
    expect(among.valueRange).toEqual(niceValueRange([14, 2]));
  });

  it('draws a single reading as its dot with no line, and two readings as one line', () => {
    const one = runChartGeometry(measure([reading(18, '2026-11-20')]), '2026-12-05', BOX);
    expect(one.dots).toHaveLength(1);
    expect(one.segments).toEqual([]);
    const two = runChartGeometry(measure([reading(18, '2026-11-20'), reading(16, '2026-11-27')]), '2026-12-05', BOX);
    expect(two.segments).toHaveLength(1);
    expect(two.segments[0]).toHaveLength(2);
  });

  it('ends a target without a judged day at the right edge with no tick, and one with a judged day at that day with a tick', () => {
    const readings = [reading(14, '2026-10-06'), reading(11, '2026-11-06')];
    const open = runChartGeometry(measure(readings, target(10, null)), '2026-12-06', BOX);
    expect(open.target).toMatchObject({ tick: false, x2: BOX.width - BOX.inset.right });
    const judged = runChartGeometry(measure(readings, target(10, '2026-11-06')), '2026-12-06', BOX);
    expect(judged.target?.tick).toBe(true);
    expect(judged.target?.x2).toBeCloseTo(judged.dots[1].x);
  });

  it('ends each stroke of the line at the clearance of its two marks, and draws none between marks whose clearances meet', () => {
    const segments = [[{ index: 0, x: 0, y: 0 }, { index: 1, x: 100, y: 0 }, { index: 2, x: 100, y: 20 }]];
    const strokes = strokesClearOfMarks(segments, (index) => (index === 0 ? 16 : 12));
    expect(strokes).toEqual([{ x1: 16, y1: 0, x2: 88, y2: 0 }]);
    expect(strokesClearOfMarks(segments, () => 9)).toHaveLength(2);
  });

  it('keeps a stroke on the line between its two marks at any slope', () => {
    const [stroke] = strokesClearOfMarks([[{ index: 0, x: 0, y: 0 }, { index: 1, x: 30, y: 40 }]], () => 10);
    expect(stroke.x1).toBeCloseTo(6);
    expect(stroke.y1).toBeCloseTo(8);
    expect(stroke.x2).toBeCloseTo(24);
    expect(stroke.y2).toBeCloseTo(32);
  });

  it('breaks the line where what is counted changed, and nowhere else', () => {
    const readings = [reading(6, '2026-09-30'), reading(5, '2026-10-31'), reading(2, '2026-11-30')];
    const changed = runChartGeometry(measure(readings, null, ['2026-11-01']), '2026-12-05', BOX);
    expect(changed.segments.map((segment) => segment.length)).toEqual([2, 1]);
    expect(changed.breaks).toHaveLength(1);
    expect(runChartGeometry(measure(readings), '2026-12-05', BOX).segments.map((segment) => segment.length)).toEqual([3]);
  });

  it('sets two different values of one day side by side under one differ sign, and two equal ones without it', () => {
    const differ = runChartGeometry(measure([reading(6.1, '2026-11-12'), reading(6.6, '2026-11-12', { basis: 'written' })]), '2026-12-05', BOX);
    expect(differ.dots[1].x - differ.dots[0].x).toBeCloseTo(BOX.sameDaySpread);
    expect(differ.differs).toHaveLength(1);
    const same = runChartGeometry(measure([reading(6.1, '2026-11-12'), reading(6.1, '2026-11-12')]), '2026-12-05', BOX);
    expect(same.differs).toEqual([]);
  });

  it('keeps value labels apart when the values they name nearly meet', () => {
    const near = runChartGeometry(measure([reading(10.1, '2026-10-06', { baseline: true }), reading(10.2, '2026-11-06')], target(10, null)), '2026-12-05', BOX, 14);
    const ys = near.valueLabels.map((label) => label.labelY).sort((a, b) => a - b);
    expect(ys).toHaveLength(3);
    for (let i = 1; i < ys.length; i += 1) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(14);
  });

  it('names today under the axis only where its label stays clear of the first and last day labels', () => {
    const first = { left: 40, right: 110 };
    const last = { left: 320, right: 390 };
    expect(todayLabelFits(215, 40, first, last, 8)).toBe(true);
    expect(todayLabelFits(135, 40, first, last, 8)).toBe(false);
    expect(todayLabelFits(138, 40, first, last, 8)).toBe(true);
    expect(todayLabelFits(300, 40, first, last, 8)).toBe(false);
    expect(todayLabelFits(292, 40, first, last, 8)).toBe(true);
  });
});
