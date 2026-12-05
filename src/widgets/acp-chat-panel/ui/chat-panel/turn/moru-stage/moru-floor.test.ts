import { describe, expect, it } from 'vitest';

import nativeRows from '@/shared/ui/marks/moru/moru-native-rows.json';

import { travelDistance, travelPoses, type TravelDirection } from './moru-floor';

const contactsOf = (row: string) => (nativeRows.floor as Record<string, number[][]>)[row]!;

describe('Moru floor walk', () => {
  it.each<TravelDirection>(['right', 'left'])('keeps one floor contact planted on every step of a walk to the %s', (direction) => {
    for (const strides of [1, 2, 5]) {
      const poses = travelPoses(direction, strides);
      let cellX = 0;
      poses.forEach((pose, index) => {
        if (index === 0) return;
        const before = contactsOf(poses[index - 1]!.row)[poses[index - 1]!.cell]!, after = contactsOf(pose.row)[pose.cell]!;
        const fromX = cellX;
        cellX += pose.dx;
        if (pose.dx === 0) return;
        const planted = fromX + before[0]! === cellX + after[0]! || fromX + before[3]! === cellX + after[3]!;
        expect(planted, `${direction} pose ${index} (cell ${pose.cell}) slides by ${pose.dx}`).toBe(true);
        expect(Number.isInteger(pose.dx)).toBe(true);
      });
    }
  });

  it('carries Moru further the more strides it takes, and the way it goes', () => {
    const right = [1, 2, 3].map((strides) => travelDistance('right', strides));
    const left = [1, 2, 3].map((strides) => travelDistance('left', strides));
    expect(right[0]).toBeGreaterThan(0);
    expect(right[1]).toBeGreaterThan(right[0]!);
    expect(right[2]).toBeGreaterThan(right[1]!);
    expect(left[0]).toBeLessThan(0);
    expect(left[2]).toBeLessThan(left[1]!);
  });

  it('turns in place, opens and closes a walk on the neutral pose, and ends each stride where it may stop', () => {
    for (const direction of ['right', 'left'] as const) {
      const poses = travelPoses(direction, 3);
      expect(poses[0]!.cell).toBe(0);
      expect(poses.at(-1)!.cell).toBe(23);
      expect(poses.filter((pose) => pose.strideEnd)).toHaveLength(3);
    }
    const left = travelPoses('left', 1);
    expect(left.slice(0, 6).every((pose) => pose.dx === 0), 'the turn to the left moves no cell').toBe(true);
    expect(left.slice(-5).every((pose) => pose.dx === 0), 'the turn back moves no cell').toBe(true);
  });
});
