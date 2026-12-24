import { describe, expect, it } from "vitest";

import { BandMotion } from "./band-motion";

const FRAME = 1 / 60;

function run(motion: BandMotion, frames: number): number[][] {
  const drawn: number[][] = [];
  for (let i = 0; i < frames; i += 1) {
    motion.advance(FRAME);
    drawn.push([...motion.positions]);
  }
  return drawn;
}

describe("BandMotion", () => {

  it("bends a running motion toward a new target from the drawn value and speed, never from zero", () => {
    const motion = new BandMotion(1);
    motion.set([0.2], "instant");
    motion.set([0.5], "follow");
    const before = run(motion, 6);
    const speed = before[5]![0]! - before[4]![0]!;
    motion.set([0.6], "follow");
    const after = run(motion, 1);
    const step = after[0]![0]! - before[5]![0]!;
    // The next frame continues in the same direction at nearly the same speed: no jump, no restart.
    expect(step).toBeGreaterThan(0);
    expect(Math.abs(step - speed)).toBeLessThan(speed * 0.5);
  });

  it("moves no further on a late frame than on a normal one", () => {
    const late = new BandMotion(1);
    const normal = new BandMotion(1);
    late.set([1], "follow");
    normal.set([1], "follow");
    late.advance(0.25);
    normal.advance(FRAME);
    expect(late.positions[0]).toBeCloseTo(normal.positions[0]!, 10);
  });
});
