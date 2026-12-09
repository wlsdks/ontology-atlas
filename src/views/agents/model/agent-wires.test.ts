import { describe, expect, it } from 'vitest';

import { wireEnds, wirePath, wirePaths } from './agent-wires';

function endOf(path: string): { x: number; y: number } {
  const numbers = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  return { x: numbers.at(-2)!, y: numbers.at(-1)! };
}

function startOf(path: string): { x: number; y: number } {
  const numbers = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  return { x: numbers[0]!, y: numbers[1]! };
}

describe('agent wires', () => {
  it('draws exactly one path per row', () => {
    expect(wirePaths([38, 114, 190, 266], 150, 140)).toHaveLength(4);
    expect(wirePaths([], 150, 140)).toEqual([]);
  });

  it('starts each wire at its row centre on the rows edge', () => {
    const paths = wirePaths([38, 114, 190], 150, 140);
    expect(paths.map(startOf)).toEqual([{ x: 0, y: 38 }, { x: 0, y: 114 }, { x: 0, y: 190 }]);
  });

  it('ends every wire on the folder tile within ±(n − 1)·3px of its centre', () => {
    for (const count of [1, 2, 4, 7]) {
      const rows = Array.from({ length: count }, (_, index) => 38 + index * 76);
      const ends = wirePaths(rows, 200, 132).map(endOf);
      for (const end of ends) {
        expect(end.x).toBe(132);
        expect(Math.abs(end.y - 200)).toBeLessThanOrEqual((count - 1) * 3);
      }
    }
  });

  it('keeps the row order at the folder, so no two wires cross at their ends', () => {
    const ends = wireEnds(4, 100);
    expect(ends).toEqual([...ends].sort((a, b) => a - b));
    expect(new Set(ends).size).toBe(4);
  });

  it('leaves and arrives level', () => {
    const path = wirePath(40, 120, 100);
    expect(path).toBe('M 0 40 C 55 40 55 120 100 120');
  });
});
