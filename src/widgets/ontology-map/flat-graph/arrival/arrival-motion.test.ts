import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ArrivalMotion } from "./arrival-motion";
import type { MapChange } from "./map-change";

const FRAME = 17;
const NOTHING: MapChange = { born: [], related: [], removed: [], unrelated: [] };
const born = (count: number, owner: string | null = "d") => Array.from({ length: count }, (_, i) => ({ id: `c${i}`, owner }));
const related = (count: number) => Array.from({ length: count }, (_, i) => ({ key: `r${i}`, from: `a${i}`, to: `b${i}` }));
const gone = (id: string) => ({ id, x: 0, y: 0, r: 8, name: [] });

/** A map that paints while the motion asks it to and sleeps otherwise. */
function map({ reducedMotion = false, agentChanged = (_: string) => false, frameMs = FRAME } = {}) {
  let requested = false;
  let frames = 0;
  const motion = new ArrivalMotion(() => { requested = true; });
  const start = performance.now();
  const run = (ms: number) => {
    const painted = frames;
    for (let left = ms; left > 0; left -= frameMs) {
      vi.advanceTimersByTime(Math.min(frameMs, left));
      if (!motion.wantsFrame && !requested) continue;
      requested = false;
      frames += 1;
      motion.step({ now: performance.now(), reducedMotion, agentChanged });
      motion.endFrame();
    }
    return frames - painted;
  };
  return { motion, run, save: (change: Partial<MapChange>) => motion.arrive({ ...NOTHING, ...change }, performance.now()), since: () => performance.now() - start };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("the clocks of what a save brings", () => {
  it("grows the line first, lands the disc a little past its size, then brings the name", () => {
    const { motion, run, save } = map();
    save({ born: born(1) });
    run(200);
    expect(motion.reachOf("c0")).toBeGreaterThan(0.5);
    expect(motion.sizeOf("c0")).toBe(0);
    let largest = 0;
    for (let i = 0; i < 24; i += 1) { run(FRAME); largest = Math.max(largest, motion.sizeOf("c0")); }
    expect(largest).toBeGreaterThan(1);
    expect(largest).toBeLessThan(1.1);
    expect(motion.sizeOf("c0")).toBe(1);
    expect(motion.nameShareOf("c0")).toBe(1);
  });

  it("gives the colour back and then asks for no frame", () => {
    const { motion, run, save } = map();
    save({ born: born(1), related: related(1), removed: [gone("x")], unrelated: [{ key: "u", from: "a", to: "b" }] });
    run(1_300);
    expect(motion.newnessOf("c0")).toBe(1);
    run(4_000);
    expect(motion.showing()).toBeNull();
    expect(motion.newnessOf("c0")).toBe(0);
    expect(run(5_000)).toBe(0);
  });

  it("paints nothing between the landing and the fade", () => {
    const { run, save } = map();
    save({ born: born(1) });
    run(700);
    expect(run(600)).toBe(0);
  });

  it.each([10, 60])("brings %i concepts of one save within one wave", (count) => {
    const { motion, run, save } = map();
    save({ born: born(count) });
    // The last one starts within 600 ms and lands 600 ms later.
    run(1_220);
    for (let i = 0; i < count; i += 1) expect(motion.sizeOf(`c${i}`), `c${i}`).toBe(1);
  });

  it("holds what a new concept contains until that concept is landing", () => {
    const { motion, run, save } = map();
    save({ born: [{ id: "cap", owner: "d" }, { id: "el", owner: "cap" }] });
    run(200);
    expect(motion.reachOf("cap")).toBeGreaterThan(0);
    expect(motion.reachOf("el")).toBe(0);
  });

  it("draws four relations of a save itself and stands the rest whole beside them", () => {
    const { motion, run, save } = map();
    save({ related: related(10) });
    run(400);
    const reaches = motion.relationFrames().map(({ reach }) => reach);
    expect(reaches.filter((reach) => reach > 0 && reach < 1)).toHaveLength(4);
    expect(reaches.filter((reach) => reach === 1)).toHaveLength(6);
  });

  it("runs one light along a relation once it is drawn, and none after the person chose something", () => {
    const { motion, run, save } = map();
    save({ related: related(1) });
    run(500);
    expect(motion.light()).toBeNull();
    run(400);
    expect(motion.light()?.relations).toHaveLength(1);
    motion.dropLight();
    expect(motion.light()).toBeNull();
  });

  it("keeps a relation's colour while the agent's turn still marks its source", () => {
    let marked = true;
    const { motion, run, save } = map({ agentChanged: () => marked });
    save({ related: related(1) });
    run(10_000);
    expect(motion.relationFrames()).toMatchObject([{ reach: 1, alpha: 1 }]);
    marked = false;
    motion.step({ now: performance.now(), reducedMotion: false, agentChanged: () => false });
    run(1_000);
    expect(motion.relationFrames()).toEqual([]);
  });

  it("takes an outline away when its concept comes back", () => {
    const { motion, run, save } = map();
    save({ removed: [gone("c0")] });
    run(400);
    expect(motion.outlineFrames()).toMatchObject([{ alpha: 1 }]);
    save({ born: born(1) });
    run(FRAME);
    expect(motion.outlineFrames()).toEqual([]);
  });

  it("shows the end state at once with reduced motion", () => {
    const { motion, run, save } = map({ reducedMotion: true });
    save({ born: born(3), related: related(1), removed: [gone("x")] });
    expect(run(FRAME)).toBe(1);
    expect([motion.reachOf("c2"), motion.sizeOf("c2"), motion.nameShareOf("c2"), motion.newnessOf("c2")]).toEqual([1, 1, 1, 1]);
    expect(motion.outlineFrames()).toMatchObject([{ alpha: 1 }]);
    expect(motion.light()).toBeNull();
    // One frame per clock that ends, none in between.
    expect(run(8_000)).toBeLessThan(12);
    expect(motion.showing()).toBeNull();
  });
});
