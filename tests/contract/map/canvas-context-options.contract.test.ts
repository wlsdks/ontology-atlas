import { describe, expect, it } from "vitest";

import { createAnimatedBackground } from "@/widgets/ontology-map/render/animated-background";
import { buildDepthDotPattern, buildGridPattern } from "@/widgets/ontology-map/render/grid";

/**
 * Offscreen buffers are composited on top of the main canvas, so they need alpha: a buffer created
 * with `alpha: false` paints its transparent pixels black and the background tiles occlude each
 * other. Each buffer builder is handed a canvas that records the options it is asked for.
 * The main canvas's own options and context-loss recovery are tested in
 * `use-topology-frame-loop.test.tsx`.
 */
function recordingCanvas(): { canvas: HTMLCanvasElement; options: unknown[] } {
  const options: unknown[] = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: (_kind: string, settings?: unknown) => {
      options.push(settings);
      return null;
    },
  } as unknown as HTMLCanvasElement;
  return { canvas, options };
}

const opaque = (settings: unknown) => (settings as { alpha?: boolean } | undefined)?.alpha === false;

describe("offscreen map buffers keep their alpha", () => {
  it.each([
    ["the grid tile", (canvas: HTMLCanvasElement) => buildGridPattern(canvas, { minorColor: "#111", majorColor: "#222", baseColor: "#000" })],
    ["the depth dot tile", (canvas: HTMLCanvasElement) => buildDepthDotPattern(canvas, { spacing: 24, radius: 1 }, "#fff")],
    ["the animated background buffer", (canvas: HTMLCanvasElement) => createAnimatedBackground("web", { inkMax: 0.2, particleRgb: "1, 2, 3" }, () => canvas)],
  ] as const)("%s asks for a context with alpha", (_name, build) => {
    const { canvas, options } = recordingCanvas();
    build(canvas);
    expect(options.length, "the builder never asked for a context").toBeGreaterThan(0);
    expect(options.filter(opaque)).toEqual([]);
  });
});
