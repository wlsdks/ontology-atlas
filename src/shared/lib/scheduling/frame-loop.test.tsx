import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFrameLoop, frameTween } from "./frame-loop";

describe("createFrameLoop", () => {
  let queued: FrameRequestCallback[];
  const runFrame = (now: number) => {
    const due = queued;
    queued = [];
    for (const callback of due) callback(now);
  };

  beforeEach(() => {
    queued = [];
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => queued.push(callback)));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks for one frame however often it is asked, and keeps going while the step returns true", () => {
    const step = vi.fn((now: number) => now < 32);
    const loop = createFrameLoop(step);
    loop.request();
    loop.request();
    expect(queued).toHaveLength(1);
    runFrame(16);
    runFrame(32);
    runFrame(48);
    expect(step.mock.calls.map(([now]) => now)).toEqual([16, 32]);
    expect(loop.pending).toBe(false);
  });

  it("runs the step a ref holds when the frame comes", () => {
    const first = vi.fn();
    const second = vi.fn();
    const ref = { current: first as (now: number) => void };
    createFrameLoop(ref).request();
    ref.current = second;
    runFrame(16);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(16);
  });

  it("draws nothing once stopped, even in a frame already dispatched, and asks for none after", () => {
    const step = vi.fn();
    const loop = createFrameLoop(step);
    loop.request();
    loop.stop();
    runFrame(16);
    loop.request();
    expect(step).not.toHaveBeenCalled();
    expect(queued).toHaveLength(0);
  });
});

describe("frameTween", () => {
  let queued: FrameRequestCallback[];
  beforeEach(() => {
    queued = [];
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => queued.push(callback)));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.spyOn(performance, "now").mockReturnValue(1000);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const runFrame = (now: number) => { const due = queued; queued = []; for (const callback of due) callback(now); };

  it("steps through its share of the time, ends on exactly 1, and asks for no frame after", () => {
    const step = vi.fn();
    frameTween(100, step);
    runFrame(1050);
    runFrame(1200);
    expect(step.mock.calls.map(([progress]) => progress)).toEqual([0.5, 1]);
    expect(queued).toHaveLength(0);
  });

  it("draws nothing more once stopped", () => {
    const step = vi.fn();
    frameTween(100, step)();
    runFrame(1050);
    expect(step).not.toHaveBeenCalled();
  });
});
