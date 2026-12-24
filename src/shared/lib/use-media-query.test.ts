import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMediaQuery } from "./use-media-query";

type Listener = () => void;

function installMatchMedia(matches: boolean) {
  const listeners = new Set<Listener>();
  const list = {
    matches,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  };
  window.matchMedia = vi.fn(() => list) as unknown as typeof window.matchMedia;
  return {
    emit(next: boolean) {
      list.matches = next;
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
  };
}

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

describe("useMediaQuery", () => {
  it("answers false where there is no matchMedia, as a prerender does", () => {
    // @ts-expect-error — reproduces the prerender environment.
    window.matchMedia = undefined;
    const { result } = renderHook(() => useMediaQuery("(pointer: coarse)"));
    expect(result.current).toBe(false);
  });

  it("answers the current match from the first render and follows a change", () => {
    const media = installMatchMedia(true);
    // `renderHook` runs effects before it returns, so only a list of every render shows a wrong first one.
    const rendered: boolean[] = [];
    const { result } = renderHook(() => {
      const matches = useMediaQuery("(pointer: coarse)");
      rendered.push(matches);
      return matches;
    });
    expect(new Set(rendered)).toEqual(new Set([true]));
    act(() => media.emit(false));
    expect(result.current).toBe(false);
  });

  it("stops listening when the component goes", () => {
    const media = installMatchMedia(false);
    const { unmount } = renderHook(() => useMediaQuery("(pointer: coarse)"));
    expect(media.listenerCount()).toBe(1);
    unmount();
    expect(media.listenerCount()).toBe(0);
  });
});
