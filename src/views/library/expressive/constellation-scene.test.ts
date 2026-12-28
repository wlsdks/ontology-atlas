import { readFileSync } from "node:fs";

import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildConstellation } from "./constellation-model";
import { mountLibraryConstellation, pageScaleFor, parallaxFollow } from "./constellation-scene";

const gpu = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock("three", async (original) => {
  const three = await original<typeof THREE>();
  class WebGLRenderer {
    render = gpu.render;
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    dispose() {}
  }
  return { ...three, WebGLRenderer };
});

/**
 * The scene needs a GPU and is proved by recording; this file covers the arithmetic (the pointer
 * tilt follows real elapsed time, not a fixed fraction per frame) and, over a stand-in renderer,
 * when a frame is drawn and what stands in it.
 */

/** Remaining distance to the target after `ms` of following in steps of `frameMs`. */
function remainingAfter(ms: number, frameMs: number): number {
  let remaining = 1;
  for (let t = 0; t < ms; t += frameMs) {
    remaining *= 1 - parallaxFollow(Math.min(frameMs, ms - t));
  }
  return remaining;
}

describe("parallaxFollow", () => {
  const HZ_120 = 1000 / 120;
  const HZ_60 = 1000 / 60;
  const HZ_30 = 1000 / 30;

  it("lands in the same place after the same time, whatever the refresh rate", () => {
    const at120 = remainingAfter(280, HZ_120);
    const at60 = remainingAfter(280, HZ_60);
    const at30 = remainingAfter(280, HZ_30);
    expect(at60).toBeCloseTo(at120, 3);
    expect(at30).toBeCloseTo(at120, 3);
  });

  it("keeps the 60Hz feel the screen was tuned at", () => {
    // One 60Hz frame moves about 6%.
    expect(parallaxFollow(HZ_60)).toBeCloseTo(0.06, 3);
  });

  it("never overshoots, and stands still for no elapsed time", () => {
    expect(parallaxFollow(0)).toBe(0);
    expect(parallaxFollow(-5)).toBe(0);
    expect(parallaxFollow(100_000)).toBeLessThanOrEqual(1);
    expect(parallaxFollow(64)).toBeLessThan(1);
  });
});

describe("pageScaleFor", () => {
  it("is ordered, so a heavier page is never drawn smaller", () => {
    const weights = [0, 0.25, 0.5, 0.75, 1];
    const sizes = weights.map(pageScaleFor);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBe(weights.length);
  });
});

/*
 * The projection is part of the weight encoding: a perspective camera divides the drawn size by
 * depth and reorders it. Reading which camera the scene builds needs no GPU.
 */
describe("the projection the weight channel depends on", () => {
  // Repo-relative: this suite runs under jsdom, where `import.meta.url` is not a file URL.
  const source = readFileSync("src/views/library/expressive/constellation-scene.ts", "utf8");

  it("is orthographic, because perspective divides the weight channel by depth", () => {
    expect(source).toContain("new THREE.OrthographicCamera(");
    expect(source).not.toContain("new THREE.PerspectiveCamera(");
  });

  it("listens for the pointer on the object's own box, never on the window", () => {
    expect(source).not.toContain('window.addEventListener("pointermove"');
    expect(source).toContain('pointerHost.addEventListener("pointermove"');
  });
});

describe("a mounted drawing is never blank", () => {
  let sees: (isIntersecting: boolean) => void;
  let resizes: () => void;
  let frames: FrameRequestCallback[];
  const runFrames = (now: number) => frames.splice(0).forEach((frame) => frame(now));

  beforeEach(() => {
    gpu.render.mockReset();
    frames = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(report: (entries: { isIntersecting: boolean }[]) => void) {
        sees = (isIntersecting) => report([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal("ResizeObserver", class {
      constructor(report: () => void) {
        resizes = report;
      }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal("cancelAnimationFrame", () => void frames.splice(0));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute("style");
  });

  const mount = () => mountLibraryConstellation(document.createElement("canvas"), buildConstellation(), { reducedMotion: false })!;
  /** How large the last mark to arrive stood in the last drawn frame: 1 once every mark is home. */
  const lastMarkSize = () => {
    const [scene] = gpu.render.mock.lastCall as [THREE.Scene];
    let marks: THREE.InstancedMesh | null = null;
    scene.traverse((object) => {
      if (object instanceof THREE.InstancedMesh && object.geometry instanceof THREE.BoxGeometry) marks = object;
    });
    const matrix = new THREE.Matrix4();
    marks!.getMatrixAt(marks!.count - 1, matrix);
    return new THREE.Vector3().setFromMatrixScale(matrix).x;
  };

  it("draws though the page is never told that it is on screen", () => {
    const drawing = mount();
    runFrames(performance.now() + 16);
    expect(gpu.render).toHaveBeenCalled();
    drawing.dispose();
  });

  it("stands whole when the first report says it is off screen", () => {
    const drawing = mount();
    sees(false);
    expect(lastMarkSize()).toBeCloseTo(1, 5);
    drawing.dispose();
  });

  it("stands whole when the window is hidden as it mounts", () => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const drawing = mount();
    expect(frames).toHaveLength(0);
    expect(lastMarkSize()).toBeCloseTo(1, 5);
    drawing.dispose();
  });

  it("is drawn again when its canvas is resized at rest, which clears it", () => {
    const drawing = mount();
    sees(false);
    gpu.render.mockClear();
    resizes();
    expect(lastMarkSize()).toBeCloseTo(1, 5);
    drawing.dispose();
  });

  it("fades its far side into the sheet it stands on", () => {
    document.documentElement.style.setProperty("--sheet-canvas", "#292826");
    const drawing = mount();
    sees(false);
    const [scene] = gpu.render.mock.lastCall as [THREE.Scene];
    expect((scene.fog as THREE.Fog).color.getHexString()).toBe("292826");
    drawing.dispose();
  });
});
