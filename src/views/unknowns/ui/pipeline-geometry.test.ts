import { describe, expect, it } from 'vitest';

import { pipelineGeometry, type PipelineBox } from './pipeline-geometry';

const box = (left: number, top: number, right: number, bottom: number): PipelineBox => ({ left, top, right, bottom });
const field = box(0, 40, 800, 200);
const node = box(856, 0, 1104, 170);
const bins = [
  { key: 'forYou' as const, box: box(1160, 0, 1460, 100) },
  { key: 'needsRun' as const, box: box(1160, 108, 1460, 150) },
  { key: 'settled' as const, box: box(1160, 158, 1460, 220) },
];

/** Every number in a path, in order. */
const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('pipelineGeometry', () => {
  it("narrows the funnel from the field's height to the batch's width at the node's left middle", () => {
    const { funnel, flight } = pipelineGeometry({ field, node, bins, batchSize: 12, lastTurn: null });
    // Mouth 8px right of the field, from its top to its bottom; 12 lines are 16.8px wide at the node, centred on y 85.
    expect(funnel!.mouth).toBe('M808 40 V200');
    expect(numbers(funnel!.d)).toEqual([808, 40, 832, 40, 832, 76.6, 856, 76.6, 856, 93.4, 832, 93.4, 832, 200, 808, 200]);
    expect(numbers(flight!)).toEqual([808, 120, 832, 120, 832, 85, 856, 85]);
  });

  it('keeps a small batch visible at the minimum width, and draws no funnel without one', () => {
    const one = pipelineGeometry({ field, node, bins, batchSize: 1, lastTurn: null });
    const ys = numbers(one.funnel!.d);
    expect(ys[7]! - ys[5]!).toBe(0);
    expect(ys[9]! - ys[7]!).toBe(10);
    expect(pipelineGeometry({ field, node, bins, batchSize: 0, lastTurn: null })).toMatchObject({ funnel: null, flight: null });
  });

  it("draws dashed 1px outlets to each bin's header before any turn, and no way back", () => {
    const { outlets, returnPath } = pipelineGeometry({ field, node, bins, batchSize: 12, lastTurn: null });
    expect(outlets.map((outlet) => [outlet.key, outlet.widthPx, outlet.dashed])).toEqual([
      ['forYou', 1, true],
      ['needsRun', 1, true],
      ['settled', 1, true],
    ]);
    expect(numbers(outlets[1]!.d)).toEqual([1104, 85, 1132, 85, 1132, 126, 1160, 126]);
    expect(returnPath).toBeNull();
  });

  it('widens each outlet by the lines the last turn sent there, and returns the unchanged ones to the field', () => {
    const lastTurn = { forYou: 2, needsRun: 1, settled: 7, same: 2 };
    const { outlets, returnPath } = pipelineGeometry({ field, node, bins, batchSize: 0, lastTurn });
    expect(outlets.map((outlet) => [outlet.widthPx, outlet.dashed])).toEqual([[3.4, false], [2.2, false], [9.4, false]]);
    expect(numbers(returnPath!).slice(0, 2)).toEqual([896, 170]);
    expect(pipelineGeometry({ field, node, bins, batchSize: 0, lastTurn: { ...lastTurn, same: 0 } }).returnPath).toBeNull();
  });

  it('draws no outlet and no way back when the bins stand under the field', () => {
    const narrow = pipelineGeometry({ field, node, bins: [], batchSize: 12, lastTurn: { forYou: 1, needsRun: 0, settled: 0, same: 3 } });
    expect(narrow.outlets).toEqual([]);
    expect(narrow.returnPath).toBeNull();
  });
});
