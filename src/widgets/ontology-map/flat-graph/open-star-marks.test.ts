import { afterEach, describe, expect, it } from "vitest";

import type { DialFrameInput } from "../dial/dial-shapes";
import { W, H, FRAME_MS, TOKENS, placedScene, model, scene, layout, syntheticModel, type Mark, cameraOn, UNPROBED, framesUntilSettled, drawnAtOnce, settleAt, pressEachInStar, smoothness, radiiAt, NARROW_FREE } from "../../../../tests/helpers/map-motion/flat-frames";
import { clearDialFrame, describeLastDialFrame } from "../dial/frame/frame";
import { paintFlatGraphFrame } from "./frame";
import { framePlan } from "./frame/state";
import { domainStarIds } from "./open-star";

afterEach(() => clearDialFrame());

it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
  "keeps the opened %s star's marks apart while the reader pinches out from 3.6 to 0.9 in 300 ms",
  (domainId) => {
    const { capabilities, elements } = domainStarIds(model, domainId);
    const star = new Set([domainId, ...capabilities, ...elements]);
    const camera = cameraOn(domainId, {});
    const opened = framesUntilSettled(camera, { focusedNodeId: domainId }, UNPROBED, 0, 3.6, 3.6, FRAME_MS);
    const pinched = framesUntilSettled(camera, { focusedNodeId: domainId }, star, opened.end + FRAME_MS, 3.6, 0.9, 300);
    expect(smoothness(pinched.frames).overlaps.slice(0, 4)).toEqual([]);
  },
);

const denseWorld = (() => {
  const m = syntheticModel(4, 5, 9);
  return { model: m, scene: placedScene(m) };
})();

it.each([
  ...["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"].map((id) => [id, { model, scene }] as const),
  ...denseWorld.model.domains.map((d) => [d.id, denseWorld] as const),
])(
  "draws every element of the opened %s star clear of every mark where a narrow free map frames it, though its largest members' discs reach past their innermost elements",
  (domainId, world) => {
    const { capabilities, elements } = domainStarIds(world.model, domainId);
    const star = new Set([domainId, ...capabilities, ...elements]);
    const camera = cameraOn(domainId, {}, world, NARROW_FREE);
    const unread: string[] = [];
    const overlaps: string[] = [];
    let now = 0;
    for (const zoom of [2.2, 2.6, 3, 3.4]) {
      const { frames, end } = framesUntilSettled(camera, { focusedNodeId: domainId }, star, now, zoom, zoom, FRAME_MS);
      now = end + 10_000;
      const input = camera(zoom, {});
      const inView = (id: string) => {
        const at = input.nodeScreen(id);
        return at !== null && at.x > 0 && at.x < W && at.y > 0 && at.y < H;
      };
      const drawn = new Set(describeLastDialFrame(W, H)!.glyphs.map((g) => g.id));
      unread.push(...[...new Set(elements)].filter((id) => inView(id) && !drawn.has(id)).map((id) => `${zoom}: ${id}`));
      overlaps.push(...smoothness(frames.slice(-1)).overlaps.map((o) => `${zoom}: ${o}`));
    }
    expect({ unread: unread.slice(0, 6), overlaps: overlaps.slice(0, 6) }).toEqual({ unread: [], overlaps: [] });
  },
);

it.each([
  ...["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"].map((id) => [id, { model, scene }] as const),
  ...denseWorld.model.domains.map((d) => [d.id, denseWorld] as const),
])(
  "opens the %s star from the overview where a narrow free map frames it with no frame drawing two marks over each other, and settles with every dot in view drawn, as dots move out of their members' discs",
  (domainId, world) => {
    const { capabilities, elements } = domainStarIds(world.model, domainId);
    const star = new Set([domainId, ...capabilities, ...elements]);
    const camera = cameraOn(domainId, {}, world, NARROW_FREE);
    const rest = drawnAtOnce(camera, {}, 0, 1);
    const opened = framesUntilSettled(camera, { focusedNodeId: domainId }, star, rest.end + FRAME_MS, 1, 2.6, 600);
    // A dot under a disc fades out before it lies half a pixel inside it, so no frame overlaps deeper whether the
    // dot moves out or is lost under the disc; the settled frame tells the two apart.
    const input = camera(2.6, {});
    const inView = (id: string) => {
      const at = input.nodeScreen(id);
      return at !== null && at.x > 0 && at.x < W && at.y > 0 && at.y < H;
    };
    const settled = opened.frames.at(-1)!;
    const lost = [...new Set(elements)].filter((id) => inView(id) && !settled.has(id));
    expect({ overlaps: smoothness(opened.frames).overlaps.slice(0, 4), lost: lost.slice(0, 4) }).toEqual({ overlaps: [], lost: [] });
  },
);

it("draws an opened star's dots again after one frame whose scale is not a number", () => {
  const domainId = "domain:code-evidence";
  const { capabilities, elements } = domainStarIds(model, domainId);
  const star = new Set([domainId, ...capabilities, ...elements]);
  const camera = cameraOn(domainId, {}, { model, scene }, NARROW_FREE);
  const dotsOf = (frame: Map<string, Mark>) => [...new Set(elements)].filter((id) => frame.has(id)).sort();
  const opened = framesUntilSettled(camera, { focusedNodeId: domainId }, star, 0, 2.2, 2.2, FRAME_MS);
  const nan = Number.NaN;
  paintFlatGraphFrame({ ...camera(2.2, { focusedNodeId: domainId, now: opened.end + FRAME_MS }), scale: nan, toScreen: () => ({ x: nan, y: nan }), nodeScreen: () => null }, TOKENS);
  const after = framesUntilSettled(camera, { focusedNodeId: domainId }, star, opened.end + 2 * FRAME_MS, 2.2, 2.2, FRAME_MS);
  expect(dotsOf(opened.frames.at(-1)!).length).toBeGreaterThan(10);
  expect(dotsOf(after.frames.at(-1)!)).toEqual(dotsOf(opened.frames.at(-1)!));
});

it("keeps every dot of a pressed member's fan drawn on each frame as the reader goes back to its star, where a narrow free map pushes the fan out of the member's disc", () => {
  const domainId = "domain:code-evidence";
  const member = "capability:repo-structure-analysis";
  const { capabilities, elements } = domainStarIds(model, domainId);
  const star = new Set([domainId, ...capabilities, ...elements]);
  const fan = model.capabilityById.get(member)!.elementIds;
  const camera = cameraOn(domainId, {}, { model, scene }, NARROW_FREE);
  const opened = framesUntilSettled(camera, { focusedNodeId: domainId }, star, 0, 2.2, 2.2, FRAME_MS);
  const pressed = framesUntilSettled(camera, { focusedNodeId: member }, UNPROBED, opened.end + FRAME_MS, 2.2, 2.2, FRAME_MS);
  const back = framesUntilSettled(camera, { focusedNodeId: domainId }, star, pressed.end + FRAME_MS, 2.2, 2.2, FRAME_MS);
  expect(fan.filter((id) => opened.frames.at(-1)!.has(id))).toEqual(fan);
  const gaps = back.frames.flatMap((frame, i) => fan.filter((id) => !frame.has(id)).map((id) => `frame ${i}: ${id}`));
  expect(gaps.slice(0, 6)).toEqual([]);
});

it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
  "keeps a selected element's ring off its capability's disc in the opened %s star",
  (domainId) => {
    const { elements } = domainStarIds(model, domainId);
    const ringPx = TOKENS.paint.selectedRingGapPx + TOKENS.paint.selectedRingPx;
    const breaches: string[] = [];
    let measured = 0;
    for (const zoom of [1, 1.5, 2, 3.6]) {
      pressEachInStar(domainId, zoom, elements.filter((id) => model.capabilityOf.has(id)), {}, (element, camera, at) => {
        const owner = model.capabilityOf.get(element)!;
        const { end } = framesUntilSettled(camera, { focusedNodeId: element }, UNPROBED, at, zoom, zoom, FRAME_MS);
        const { discs, glyphs } = describeLastDialFrame(W, H)!;
        const self = [...discs, ...glyphs].find((m) => m.id === element);
        const cap = discs.find((m) => m.id === owner);
        if (!self || !cap) return end;
        measured += 1;
        const gap = Math.hypot(self.x - cap.x, self.y - cap.y) - self.r - ringPx - cap.r;
        if (gap < 0) breaches.push(`${element} on ${owner} at zoom ${zoom}: ${gap.toFixed(1)}px`);
        return end;
      });
    }
    expect(breaches).toEqual([]);
    expect(measured, "most selections were measured, not skipped").toBeGreaterThanOrEqual(elements.length * 3);
  },
);

it("moves a selection between two elements of one capability with no frame jump", () => {
  const domainId = "domain:human-workbench";
  const { elements } = domainStarIds(model, domainId);
  const [first, second] = elements.filter((id) => model.capabilityOf.get(id) === "capability:library-workspace");
  expect(first && second).toBeTruthy();
  const jumps: string[] = [];
  for (const zoom of [1, 2]) {
    const camera = cameraOn(domainId, {});
    const rest = drawnAtOnce(camera, {}, 0, 1);
    const opened = framesUntilSettled(camera, { focusedNodeId: domainId }, UNPROBED, rest.end + FRAME_MS, 1, zoom, 600);
    const chosen = framesUntilSettled(camera, { focusedNodeId: first! }, UNPROBED, opened.end + FRAME_MS, zoom, zoom, 600);
    const last = new Map<string, { x: number; y: number }>();
    for (let i = 0, now = chosen.end + FRAME_MS; i < 45; i += 1, now += FRAME_MS) {
      paintFlatGraphFrame(camera(zoom, { focusedNodeId: second!, now }), TOKENS);
      const { discs, glyphs } = describeLastDialFrame(W, H)!;
      for (const id of [first!, second!]) {
        const mark = [...discs, ...glyphs].find((m) => m.id === id);
        if (!mark) continue;
        const was = last.get(id);
        if (was && Math.hypot(mark.x - was.x, mark.y - was.y) > 3) jumps.push(`${id} at zoom ${zoom}, frame ${i}: ${Math.hypot(mark.x - was.x, mark.y - was.y).toFixed(1)}px`);
        last.set(id, { x: mark.x, y: mark.y });
      }
    }
  }
  expect(jumps).toEqual([]);
});

describe("a mark's drawn radius across frames", () => {
  it("takes its radius at once when it comes back on screen, however long it was away", () => {
    const worldKey = {};
    const away = cameraOn("domain:agent-access", worldKey);
    const home = cameraOn("domain:code-evidence", worldKey);
    framesUntilSettled(cameraOn(null, worldKey), {}, new Set(), 0, 1, 1, FRAME_MS);
    let now = 10_000;
    for (let i = 0; i < 300; i += 1, now += FRAME_MS) {
      expect(radiiAt(away, 4, { now }).has("domain:code-evidence"), "the domain is off screen while the reader is away").toBe(false);
    }
    const back = radiiAt(home, 4, { now }).get("domain:code-evidence")!;
    framesUntilSettled(home, {}, new Set(), now + FRAME_MS, 4, 4, FRAME_MS);
    const settled = radiiAt(home, 4, { now: now + 60_000 }).get("domain:code-evidence")!;
    expect(back).toBeCloseTo(settled, 3);
  });

  it("settles a mark whose room at this zoom is smaller than its opened radius", () => {
    const camera = cameraOn("domain:agent-access", {});
    const opened = framesUntilSettled(camera, { focusedNodeId: "domain:agent-access" }, new Set(), 0, 1, 1, FRAME_MS);
    expect(() => framesUntilSettled(camera, { focusedNodeId: "capability:in-app-coding-agent" }, new Set(), opened.end + FRAME_MS, 1, 1, FRAME_MS)).not.toThrow();
  });

  // An element's dot draws only once the reader has zoomed in.
  it.each([
    ["capability:repo-structure-analysis", 1],
    ["domain:code-evidence", 1],
    [model.capabilityById.get("capability:repo-structure-analysis")!.elementIds[0]!, 4],
  ] as const)(
    "grows %s under the pointer at zoom %s by the hover growth without a jump, and gives it back when the pointer leaves",
    (id, zoom) => {
      const camera = cameraOn(id, {});
      const ids = new Set([id]);
      const rest = framesUntilSettled(camera, {}, ids, 0, zoom, zoom, FRAME_MS);
      const restR = rest.frames.at(-1)!.get(id)!.r;
      const hovered = framesUntilSettled(camera, { hoveredNodeId: id }, ids, rest.end + FRAME_MS, zoom, zoom, FRAME_MS);
      const left = framesUntilSettled(camera, {}, ids, hovered.end + FRAME_MS, zoom, zoom, FRAME_MS);
      const grown = hovered.frames.at(-1)!.get(id)!.r;
      console.log(`[hover growth] ${id} at zoom ${zoom}: ${restR.toFixed(2)} -> ${grown.toFixed(2)} px over ${hovered.frames.length} frames`);
      expect(grown - restR, "grows at least the hover growth").toBeGreaterThanOrEqual(TOKENS.paint.hoverGrowPx - 0.05);
      expect(hovered.frames[0]!.get(id)!.r, "the first hovered frame starts the growth, not ends it").toBeLessThan(grown - 0.5);
      expect(smoothness([rest.frames.at(-1)!, ...hovered.frames, ...left.frames]).pxPerMs).toBeLessThanOrEqual(TOKENS.paint.markPxPerMs + 1e-9);
      expect(left.frames.at(-1)!.get(id)!.r).toBeCloseTo(restR, 3);
    },
  );

  it("takes the hover growth at once under reduced motion", () => {
    const id = "capability:repo-structure-analysis";
    const camera = cameraOn(id, {});
    const ids = new Set([id]);
    const rest = framesUntilSettled(camera, { reducedMotion: true }, ids, 0, 1, 1, FRAME_MS);
    const hovered = framesUntilSettled(camera, { hoveredNodeId: id, reducedMotion: true }, ids, rest.end + FRAME_MS, 1, 1, FRAME_MS);
    expect(hovered.frames[0]!.get(id)!.r).toBeCloseTo(rest.frames.at(-1)!.get(id)!.r + TOKENS.paint.hoverGrowPx, 3);
  });

  it("moves no further across a stalled frame than across a frame of two 60 Hz frames", () => {
    const radiiAfterGap = (gapMs: number) => {
      const camera = cameraOn("domain:code-evidence", {});
      framesUntilSettled(camera, {}, new Set(), 0, 3.6, 3.6, FRAME_MS);
      radiiAt(camera, 3.6, { now: 20_000, focusedNodeId: "domain:code-evidence" });
      return radiiAt(camera, 3.6, { now: 20_000 + gapMs, focusedNodeId: "domain:code-evidence" });
    };
    const stalled = radiiAfterGap(200);
    const twoFrames = radiiAfterGap(34);
    expect([...stalled].filter(([id, r]) => Math.abs(r - twoFrames.get(id)!) > 1e-6).map(([id]) => id)).toEqual([]);
    expect([...stalled].some(([id, r]) => r !== radiiAt(cameraOn("domain:code-evidence", {}), 3.6, { now: 0 }).get(id)), "the stalled frame still moved the star").toBe(true);
  });
});

describe.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer"])("the %s star while the camera zooms", (domainId) => {
  const { capabilities, elements } = domainStarIds(model, domainId);
  const star = new Set([domainId, ...capabilities, ...elements]);
  const member = capabilities[0]!;
  const limit = TOKENS.paint.markPxPerMs + 1e-9;
  const contextAlphas = new Map([...layout.positions.keys()].map((id) => [id, 1]));

  it.each([["closed", {}], ["open", { contextAlphas }]] as const)(
    "with the dock %s grows, hands over to a member and closes no faster than its radius limit, two marks never overlapping",
    (_, dock) => {
      const camera = cameraOn(domainId, {});
      const rest = framesUntilSettled(camera, dock, star, 0, 1, 1, FRAME_MS);
      const opened = framesUntilSettled(camera, { ...dock, focusedNodeId: domainId }, star, rest.end + FRAME_MS, 1, 3.6, 600);
      const pressed = framesUntilSettled(camera, { ...dock, focusedNodeId: member }, star, opened.end + FRAME_MS, 3.6, 3.6, FRAME_MS);
      const closed = framesUntilSettled(camera, dock, star, pressed.end + FRAME_MS, 3.6, 1, 600);
      const legs = [["open", [rest.frames.at(-1)!, ...opened.frames]], ["member", [opened.frames.at(-1)!, ...pressed.frames]], ["close", [pressed.frames.at(-1)!, ...closed.frames]]] as const;
      for (const [leg, frames] of legs) {
        const { pxPerMs, worst, overlaps } = smoothness(frames);
        expect(pxPerMs, `${leg}: ${worst}`).toBeLessThanOrEqual(limit);
        expect(overlaps.slice(0, 4), leg).toEqual([]);
      }
    },
  );


  it("settles at once under reduced motion", () => {
    const camera = cameraOn(domainId, {});
    framesUntilSettled(camera, { reducedMotion: true }, UNPROBED, 0, 3.6, 3.6, FRAME_MS);
    const opened = framesUntilSettled(camera, { reducedMotion: true, focusedNodeId: domainId }, star, 100, 3.6, 3.6, FRAME_MS);
    const radii = (frame: Map<string, Mark>) => [...frame].map(([id, m]) => [id, m.r.toFixed(3)]);
    expect(radii(opened.frames[0]!), "the first frame draws the opened star").toEqual(radii(opened.frames.at(-1)!));
  });
});

describe("an element its domain holds itself", () => {
  it("hangs from the domain by the line a member capability has, so it does not read as a stray dot", () => {
    const domain = model.domains.find((d) => d.directElementIds.length > 0 && d.capabilityIds.length > 0)!;
    const elementId = domain.directElementIds[0]!;
    settleAt(cameraOn(domain.id, {}), 1.5, { focusedNodeId: domain.id });
    const lineTo = (mark: { x: number; y: number }) => framePlan.segments.find((s) => Math.hypot(s.x1 - mark.x, s.y1 - mark.y) < 0.5);
    const own = lineTo(framePlan.dots.find((d) => d.id === elementId)!);
    const member = lineTo(framePlan.discs.find((d) => d.id === domain.capabilityIds[0])!);
    expect(own).toBeDefined();
    expect({ alpha: own!.alpha, toElement: own!.toElement }).toEqual({ alpha: member!.alpha, toElement: member!.toElement });
  });
});

describe("room round a growing mark", () => {
  /** Edge-to-edge screen air every mark keeps from the one a selection or hover grows; a hair under the rule's 6 px for float error. */
  const LEAST_AIR_PX = 5.9;
  const ring = TOKENS.paint.selectedRingGapPx + TOKENS.paint.selectedRingPx;
  const settledMarks = (zoom: number, over: Partial<DialFrameInput>) => {
    settleAt(cameraOn(null, {}), zoom, over);
    const probe = describeLastDialFrame(W, H)!;
    return [...probe.discs, ...probe.glyphs].filter((m) => m.id !== null && m.r > 0.5 && m.x > 0 && m.y > 0 && m.x < W && m.y < H);
  };
  /** The least edge-to-edge air between `grower` (its ring counted when selected) and any other drawn mark. */
  const leastAir = (marks: ReturnType<typeof settledMarks>, grower: string | null, selected: string | null) => {
    let least = Infinity;
    for (const [i, a] of marks.entries()) for (const b of marks.slice(i + 1)) {
      if (grower !== null && a.id !== grower && b.id !== grower) continue;
      const reach = (m: typeof a) => m.r + (m.id === selected ? ring : 0);
      least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y) - reach(a) - reach(b));
    }
    return least;
  };
  const growers = [...model.capabilityById.keys(), ...[...model.capabilityById.values()].flatMap((c) => c.elementIds)];

  it.each([[1], [1.6]])("keeps every drawn mark 6 px clear of another at rest, and of the mark a selection or hover grows, at %fx the overview", (zoom) => {
    expect(leastAir(settledMarks(zoom, {}), null, null)).toBeGreaterThanOrEqual(LEAST_AIR_PX);
    const crowded: string[] = [];
    for (const id of growers) {
      if (leastAir(settledMarks(zoom, { focusedNodeId: id }), id, id) < LEAST_AIR_PX) crowded.push(`selected ${id}`);
      if (leastAir(settledMarks(zoom, { hoveredNodeId: id }), id, null) < LEAST_AIR_PX) crowded.push(`hovered ${id}`);
    }
    expect(crowded).toEqual([]);
  });
});
