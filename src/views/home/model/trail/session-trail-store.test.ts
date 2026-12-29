import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  adoptSessionTrailScope,
  clearSessionTrail,
  useSessionTrail,
  visitSessionTrail,
} from "./session-trail-store";

// Module state outlives each test, so every test opens its own folder scope.
describe("session trail store", () => {
  it("starts an empty trail when another folder opens, and does not bring the old walk back", () => {
    adoptSessionTrailScope("folder-first");
    visitSessionTrail("folder-first", "A");
    visitSessionTrail("folder-first", "B");

    expect(adoptSessionTrailScope("folder-second")).toBe("switched");
    expect(renderHook(() => useSessionTrail("folder-second")).result.current.steps).toEqual([]);
    adoptSessionTrailScope("folder-first");
    expect(renderHook(() => useSessionTrail("folder-first")).result.current.steps).toEqual([]);
  });

  it("shows nothing before the folder is known or for a folder it does not hold", () => {
    adoptSessionTrailScope("folder-held");
    visitSessionTrail("folder-held", "A");
    expect(renderHook(() => useSessionTrail(null)).result.current.steps).toEqual([]);
    expect(renderHook(() => useSessionTrail("folder-other")).result.current.steps).toEqual([]);
  });

  it("dates a concept by its last visit", () => {
    vi.useFakeTimers({ now: 1_000 });
    try {
      adoptSessionTrailScope("folder-dated");
      visitSessionTrail("folder-dated", "A");
      visitSessionTrail("folder-dated", "B");
      vi.setSystemTime(9_000);
      visitSessionTrail("folder-dated", "A");
      expect([...renderHook(() => useSessionTrail("folder-dated")).result.current.visitedAt]).toEqual([["A", 9_000], ["B", 1_000]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps revisits as steps, ignores an immediate repeat and clears to empty", () => {
    adoptSessionTrailScope("folder-steps");
    const { result } = renderHook(() => useSessionTrail("folder-steps"));
    act(() => {
      for (const id of ["A", "A", "B", "A"]) visitSessionTrail("folder-steps", id);
    });
    expect(result.current.steps).toEqual(["A", "B", "A"]);
    act(() => clearSessionTrail("folder-steps"));
    expect(result.current.steps).toEqual([]);
  });
});
