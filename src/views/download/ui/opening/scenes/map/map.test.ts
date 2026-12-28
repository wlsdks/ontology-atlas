import { describe, expect, it } from 'vitest';
import { cameraAt } from './camera';
import { agentLightAt, type Stop } from './journey';
import { clearOfWords } from './quiet';
import { layRepository } from './repository';

const stage = { width: 1440, height: 900, textBottom: 344 };

describe('the invented repository', () => {
  it('is the same on every visit', () => {
    expect(layRepository()).toEqual(layRepository());
  });

  it('gives each file of the story a place of its own', () => {
    const { places, told } = layRepository();
    expect(new Set(Object.values(told)).size).toBe(Object.keys(told).length);
    expect(Object.values(told).map((index) => places[index]!.kind)).toEqual(Object.values(told).map(() => 'file'));
    expect(places[told.history]!.name).toBe('history.mjs');
  });
});

describe("the agent's light", () => {
  it('runs without a jump from the task to the last file', () => {
    const { places, told } = layRepository();
    const stops: Stop[] = [told.rules, told.coupon, told.round].map((index, order) => ({ place: places[index]!, at: 1.35 + order * 0.5, lift: 30, changed: true }));
    const at = (t: number) => agentLightAt(t, cameraAt(t, stage), { x: 850, y: 410 }, stops);
    expect(at(1)).toBeNull();
    let last = at(1.04)!;
    expect(Math.hypot(last.x - 850, last.y - 410)).toBeLessThan(25);
    for (let t = 1.041; t < 2.6; t += 0.001) {
      const next = at(t)!;
      expect(Math.hypot(next.x - last.x, next.y - last.y)).toBeLessThan(6);
      last = next;
    }
  });
});

describe('the map under words', () => {
  it('gives way inside a box and comes back over its margin', () => {
    const box = { left: 100, top: 100, right: 200, bottom: 120, strength: 0.8, margin: 20 };
    expect(clearOfWords([box], 150, 110)).toBeCloseTo(0.2);
    expect(clearOfWords([box], 210, 110)).toBeCloseTo(0.6);
    expect(clearOfWords([box], 230, 110)).toBe(1);
  });
});
