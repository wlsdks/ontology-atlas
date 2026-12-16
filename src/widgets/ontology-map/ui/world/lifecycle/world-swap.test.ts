import { afterEach, describe, expect, it, vi } from "vitest";
import { announceWorldSwap, isWorldBuilding, markWorldBuilding, onWorldSwap } from "./world-swap";

const marksNamed = (name: string) => performance.getEntriesByName(name, "mark");

afterEach(() => {
  performance.clearMarks();
});

describe("world swap perf marks", () => {
  it("marks layoutRequested when a build starts and layoutDrawn when it swaps in, in that order", () => {
    const worldRef = {};
    markWorldBuilding(worldRef, true);
    expect(marksNamed("layoutRequested")).toHaveLength(1);
    expect(marksNamed("layoutDrawn")).toHaveLength(0);
    markWorldBuilding(worldRef, false);
    announceWorldSwap(worldRef);
    const [requested] = marksNamed("layoutRequested");
    const [drawn] = marksNamed("layoutDrawn");
    expect(drawn).toBeDefined();
    expect(drawn!.startTime).toBeGreaterThanOrEqual(requested!.startTime);
  });

  it("leaves no layoutDrawn for a build cancelled before its swap", () => {
    const worldRef = {};
    markWorldBuilding(worldRef, true);
    markWorldBuilding(worldRef, false);
    expect(marksNamed("layoutDrawn")).toHaveLength(0);
  });

  it("keeps only the newest mark of each name in the buffer however many builds run", () => {
    const worldRef = {};
    for (let i = 0; i < 5; i += 1) {
      markWorldBuilding(worldRef, true);
      markWorldBuilding(worldRef, false);
      announceWorldSwap(worldRef);
    }
    expect(marksNamed("layoutRequested")).toHaveLength(1);
    expect(marksNamed("layoutDrawn")).toHaveLength(1);
  });
});

describe("world swap state", () => {
  it("reports a build in flight until it is marked done", () => {
    const worldRef = {};
    expect(isWorldBuilding(worldRef)).toBe(false);
    markWorldBuilding(worldRef, true);
    expect(isWorldBuilding(worldRef)).toBe(true);
    markWorldBuilding(worldRef, false);
    expect(isWorldBuilding(worldRef)).toBe(false);
  });

  it("calls a swap listener on every swap until it unsubscribes", () => {
    const worldRef = {};
    const listener = vi.fn();
    const stop = onWorldSwap(worldRef, listener);
    announceWorldSwap(worldRef);
    announceWorldSwap(worldRef);
    stop();
    announceWorldSwap(worldRef);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
