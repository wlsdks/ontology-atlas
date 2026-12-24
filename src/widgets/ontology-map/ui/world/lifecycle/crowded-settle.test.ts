import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CrowdedSettle, HANDS_OFF_MS, settleWaitMs, type MapQuiet } from "./crowded-settle";

const NONE: ReadonlySet<string> = new Set();
const quiet = (over: Partial<MapQuiet> = {}): MapQuiet => ({ now: 10_000, turnRuns: false, held: false, lastTouchedAt: 0, ...over });

describe("when a crowded domain may settle", () => {
  it("settles at once on a map nobody touches", () => expect(settleWaitMs(quiet())).toBe(0));
  it("waits for the agent's turn", () => expect(settleWaitMs(quiet({ turnRuns: true }))).toBeGreaterThan(0));
  it("waits while the person holds the map", () => expect(settleWaitMs(quiet({ held: true }))).toBeGreaterThan(0));
  it("waits until the last touch is far enough back", () => expect(settleWaitMs(quiet({ lastTouchedAt: 9_900 }))).toBe(HANDS_OFF_MS - 100));
});

describe("the settle after a crowded save", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("asks once, after the turn, for every domain its saves crowded", () => {
    const settle = new CrowdedSettle();
    const asked = vi.fn();
    let turnRuns = true;
    const now = () => quiet({ turnRuns });
    settle.drew(["domain:a"], NONE, now, asked);
    settle.drew(["domain:b"], NONE, now, asked);
    vi.advanceTimersByTime(5_000);
    expect(asked).not.toHaveBeenCalled();
    turnRuns = false;
    vi.advanceTimersByTime(HANDS_OFF_MS);
    expect(asked).toHaveBeenCalledTimes(1);
    expect([...settle.due]).toEqual(["domain:a", "domain:b"]);
  });

  it("does not ask again for a domain that stayed crowded after it settled", () => {
    const settle = new CrowdedSettle();
    const asked = vi.fn();
    settle.drew(["domain:a"], NONE, quiet, asked);
    settle.drew(["domain:a"], settle.due, quiet, asked);
    vi.advanceTimersByTime(5_000);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(settle.due.size).toBe(0);
  });

  it("forgets what waits when the folder changes", () => {
    const settle = new CrowdedSettle();
    const asked = vi.fn();
    settle.drew(["domain:a"], NONE, () => quiet({ held: true }), asked);
    settle.stop();
    vi.advanceTimersByTime(5_000);
    expect(asked).not.toHaveBeenCalled();
  });
});
