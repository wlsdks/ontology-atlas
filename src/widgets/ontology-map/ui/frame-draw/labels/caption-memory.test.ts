import { describe, expect, it, vi } from "vitest";

import type { DialFrameResult } from "../../../dial/dial-shapes";
import type { DrawnFocusLine } from "../../../flat-graph/frame";
import { FLAT_MOTION } from "../../../flat-graph/motion";
import { captionNormal, placeRelationCaptions, type CaptionReservation } from "../../../render/relation-captions";
import type { WorldEdge } from "../../world/topology-world";
import type { FrameInputs } from "../frame-begin";
import { lastDrawnRelationCaptions } from "../frame-state";
import { CaptionMemory } from "./caption-memory";
import { paintFocusLineCaptions } from "./line-captions";

const flat = vi.hoisted(() => ({ lines: [] as unknown[] }));
vi.mock("../../../flat-graph/frame", () => ({ lastFocusLines: () => flat.lines, lastProjectDiscs: () => [], eachDrawnExitTag: () => {} }));

const FRAME_MS = 1000 / 60;
const SAFE = { left: 0, right: 400, top: 0, bottom: 200 };
const LINE = { a: { x: 50, y: 100 }, c: { x: 200, y: 100 }, b: { x: 350, y: 100 } };
const CAPTION = { edgeId: "depends", text: "depends on", x: 200, y: 100, priority: 4, normal: captionNormal(LINE.a, LINE.b), line: LINE, slides: true };
const ON_THE_MIDDLE: CaptionReservation = { minX: 160, maxX: 240, minY: 40, maxY: 160 };

/** Draws `frames` frames with `marks` in the way and answers what each one drew, and whether it asked for another. */
function draw(memory: CaptionMemory, marks: readonly CaptionReservation[], frames: number, clock: { now: number }, reducedMotion = false) {
  return Array.from({ length: frames }, () => {
    clock.now += FRAME_MS;
    memory.beginFrame();
    const placed = placeRelationCaptions([{ ...CAPTION, held: memory.seatOf("depends") }], marks, SAFE, (text) => text.length * 6, 20, { fades: !reducedMotion });
    const { captions, moving } = memory.step(placed, clock.now, reducedMotion);
    return { x: captions[0]?.x ?? null, ink: captions[0]?.ink ?? 0, count: captions.length, moving };
  });
}

describe("where a Flat caption stood and how strongly it drew", () => {
  it("fades a caption out where it stood before it comes in at its new place, never two at once", () => {
    const memory = new CaptionMemory();
    const clock = { now: 1000 };
    const settled = draw(memory, [], 20, clock).at(-1)!;
    expect(settled).toEqual({ x: 200, ink: 1, count: 1, moving: false });

    const frames = [settled, ...draw(memory, [ON_THE_MIDDLE], 30, clock)];
    const step = FRAME_MS / Math.min(FLAT_MOTION.riseMs, FLAT_MOTION.exitMs) + 1e-9;
    for (let i = 1; i < frames.length; i += 1) {
      const before = frames[i - 1]!;
      const now = frames[i]!;
      expect(now.count).toBeLessThanOrEqual(1);
      expect(Math.abs(now.ink - before.ink), `frame ${i}: ink steps at most one frame of the fade`).toBeLessThanOrEqual(step);
      if (now.x !== null && before.x !== null) expect(now.x, `frame ${i}: a drawn caption stays where it stood`).toBe(before.x);
    }
    expect(frames.at(-1)).toEqual({ x: 125, ink: 1, count: 1, moving: false });
    expect(frames.filter((frame) => frame.ink < 1).every((frame) => frame.moving), "the map keeps drawing until the fade is done").toBe(true);
  });

  it("comes in only where its new place has stayed clear, so a place taken again never flashes", () => {
    const memory = new CaptionMemory();
    const clock = { now: 1000 };
    draw(memory, [], 20, clock);
    const gone = draw(memory, [ON_THE_MIDDLE], 10, clock);
    expect(gone.at(-1)).toMatchObject({ count: 0, moving: true });
    // The place beside it clears for a few frames at a time, as marks pass over it while the map zooms.
    const whole: CaptionReservation = { minX: 0, maxX: 400, minY: 0, maxY: 200 };
    for (let pass = 0; pass < 5; pass += 1) {
      expect(draw(memory, [whole], 4, clock).every((frame) => frame.count === 0)).toBe(true);
      expect(draw(memory, [ON_THE_MIDDLE], 4, clock).every((frame) => frame.count === 0 && frame.moving)).toBe(true);
    }
    expect(draw(memory, [ON_THE_MIDDLE], 20, clock).at(-1)).toEqual({ x: 125, ink: 1, count: 1, moving: false });
  });

  it("holds the new place when the middle frees again", () => {
    const memory = new CaptionMemory();
    const clock = { now: 1000 };
    draw(memory, [ON_THE_MIDDLE], 20, clock);
    expect(new Set(draw(memory, [], 20, clock).map(({ x, ink }) => `${x} at ${ink}`))).toEqual(new Set(["125 at 1"]));
  });

  it("takes a new place whole and at once under reduced motion", () => {
    const memory = new CaptionMemory();
    const clock = { now: 1000 };
    expect(draw(memory, [], 1, clock, true)).toEqual([{ x: 200, ink: 1, count: 1, moving: false }]);
    expect(draw(memory, [ON_THE_MIDDLE], 1, clock, true)).toEqual([{ x: 125, ink: 1, count: 1, moving: false }]);
  });

  it("forgets a place once a frame draws no caption there", () => {
    const memory = new CaptionMemory();
    const clock = { now: 1000 };
    draw(memory, [ON_THE_MIDDLE], 20, clock);
    memory.beginFrame();
    expect(draw(memory, [], 20, clock).at(-1)).toMatchObject({ x: 200, ink: 1 });
  });
});

describe("captions painted frame after frame", () => {
  const ctx = { measureText: (text: string) => ({ width: text.length * 6 }), save() {}, restore() {}, fillRect() {}, fillText() {} };
  const edge = { id: "dep", sourceId: "capability:a", targetId: "capability:b", relationType: "depends_on" } as unknown as WorldEdge;
  const line: DrawnFocusLine = { key: "needs:capability:a>capability:b", path: { ...LINE, tip: LINE.b, angle: 0 }, reach: 1 };
  const world = () => ({ edges: [edge] }) as unknown as FrameInputs["world"];
  let now = 1000;
  const paint = (on: FrameInputs["world"], marks: readonly CaptionReservation[], relationCaptions: ReadonlyMap<string, string> | null = new Map([["dep", "depends on"]])) => {
    flat.lines = [line];
    const frame = {
      ctx, world: on, relationCaptions, focusedNodeId: "capability:a", viewportWidth: 400, viewportHeight: 200, panelInsets: null, reducedMotion: false,
      now: (now += FRAME_MS), tokens: { safeInsetTop: 0, safeInsetBottom: 0, canvasBgNear: "ground", labelCapability: "ink" },
    } as unknown as FrameInputs;
    const result = { marks: { discs: [], glyphs: [], texts: marks.map((box) => ({ box })) }, branchMembersAnimating: false } as unknown as DialFrameResult;
    paintFocusLineCaptions(frame, result, { domainOf: new Map() });
    const [caption] = lastDrawnRelationCaptions();
    return { x: caption && Math.round(caption.x), ink: caption?.ink, animating: result.branchMembersAnimating };
  };
  const last = (frames: number, ...args: Parameters<typeof paint>) => Array.from({ length: frames }, () => paint(...args)).at(-1);

  it("hold the seat they took, and keep the map drawing only while one changes", () => {
    const on = world();
    expect(last(2, on, [])).toEqual({ x: 200, ink: 1, animating: false });
    expect(paint(on, [ON_THE_MIDDLE])).toMatchObject({ x: 200, animating: true });
    expect(last(30, on, [ON_THE_MIDDLE])).toEqual({ x: 110, ink: 1, animating: false });
    expect(last(30, on, [])).toEqual({ x: 110, ink: 1, animating: false });
  });

  it("hold nothing over a closed dock or on another world", () => {
    const on = world();
    expect(last(2, on, [ON_THE_MIDDLE])).toMatchObject({ x: 110, ink: 1 });
    expect(last(2, world(), [])).toMatchObject({ x: 200, ink: 1 });
    paint(on, [], null);
    expect(last(30, on, [])).toMatchObject({ x: 200, ink: 1 });
  });
});
