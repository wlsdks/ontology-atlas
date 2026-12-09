import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHeldFlag } from "./use-held-flag";

describe("useHeldFlag", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("rides out a drop shorter than the hold", () => {
    const { result, rerender } = renderHook(({ value }) => useHeldFlag(value, 300), { initialProps: { value: true } });
    rerender({ value: false });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(100));
    rerender({ value: true });
    act(() => vi.advanceTimersByTime(400));
    expect(result.current).toBe(true);
  });

  it("turns off once the drop outlasts the hold", () => {
    const { result, rerender } = renderHook(({ value }) => useHeldFlag(value, 300), { initialProps: { value: true } });
    rerender({ value: false });
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe(false);
  });

  it("turns on at once and off at once on release", () => {
    const { result, rerender } = renderHook(({ value, release }) => useHeldFlag(value, 300, release), { initialProps: { value: false, release: false } });
    rerender({ value: true, release: false });
    expect(result.current).toBe(true);
    rerender({ value: false, release: true });
    expect(result.current).toBe(false);
  });
});
