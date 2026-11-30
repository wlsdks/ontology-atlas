// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerGatedFrameClient } from "@/views/download/lib/page-motion/gateway-frame-loop";
import { GatewayFx } from "@/views/download/ui/GatewayFx";
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

vi.mock("@/views/download/lib/page-motion/gateway-frame-loop", () => ({ registerGatedFrameClient: vi.fn(() => () => {}) }));

/**
 * Under `prefers-reduced-motion` the download page's field draws one still frame and never starts
 * its frame loop, and the entrance choreography is replaced by always visible. The pointer half is
 * tested in `GatewayFx.test.tsx`; the Library's constellation in `constellation-lifecycle.test.ts`.
 */

/** A 2D context whose every method is a no-op, enough for the field to paint its first frame. */
function fakeContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: vi.fn() };
  return new Proxy({} as Record<string, unknown>, {
    get: (target, key) => {
      if (key in target) return target[key as string];
      if (key === "createRadialGradient" || key === "createLinearGradient") return () => gradient;
      return vi.fn();
    },
    set: (target, key, value) => {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const prefers = (reduced: boolean) =>
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: reduced && query.includes("reduce"), addEventListener: vi.fn(), removeEventListener: vi.fn() })));

/** Mounts the field and lets the delayed loop start time pass; returns how many loops registered. */
function loopsAfterMount(reduced: boolean): number {
  prefers(reduced);
  render(createElement(GatewayFx));
  act(() => vi.advanceTimersByTime(5_000));
  return vi.mocked(registerGatedFrameClient).mock.calls.length;
}

describe("gateway FX: reduced-motion equivalent", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(registerGatedFrameClient).mockClear();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeContext());
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("the field starts no frame loop under reduced motion", () => {
    expect(loopsAfterMount(true)).toBe(0);
  });

  it("the field starts its frame loop otherwise, so the test above can fail", () => {
    expect(loopsAfterMount(false)).toBe(1);
  });

  it("(b') the reduced-motion equivalent of the gateway entrance choreography sits after the base-layer kill rule", () => {
    const css = readGlobalCss();
    // The carve-out must sit inside the same layer as the global kill rule
    // (@layer base) and after it to win — an !important outside the layer loses to one
    // inside it (measured).
    const kill = css.indexOf("animation-duration: 0.01ms");
    expect(kill).toBeGreaterThan(-1);
    // The carve-out is the `!important` rule; the plain `.gateway-rise` rest state lives elsewhere.
    const carve = css.search(/\.gateway-rise\s*\{[^}]*opacity: 1 !important/);
    expect(carve, "the gateway reduced-motion carve-out is missing").toBeGreaterThan(-1);
    expect(carve, "the carve-out comes before the global kill rule, so it silently loses").toBeGreaterThan(kill);
    const block = css.slice(carve, css.indexOf("}", carve));
    expect(block).toContain("opacity: 1 !important");
    expect(block).toContain("transform: none !important");
  });
});
