import { afterEach, describe, expect, it } from "vitest";

import type { DialFrameInput, Point } from "../dial/dial-shapes";
import { W, H, FRAME_MS, TOKENS, placedScene, model, scene, layout, alsoOnWitnessedShape, syntheticModel, type Mark, CAPTION_ROLES, cameraOn, UNPROBED, framesUntilSettled, drawnAtOnce, pressEachInStar, crowdedNames, type Probe, restingFrames, INSET_PX, NARROW_FREE, paintedInks, inksOf } from "../../../../tests/helpers/map-motion/flat-frames";
import { silentContext } from "../../../../tests/helpers/map-motion/silent-canvas";
import { clearDialFrame, describeLastDialFrame } from "../dial/frame/frame";
import { paintFlatGraphFrame } from "./frame";
import { domainStarIds } from "./open-star";

afterEach(() => clearDialFrame());

alsoOnWitnessedShape(() => {
  it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
    "names the opened %s star, and each member pressed in it, at rest without a name on another name or on a mark not its own",
    (domainId) => {
      const { capabilities, elements } = domainStarIds(model, domainId);
      const star = new Set([domainId, ...capabilities, ...elements]);
      const crowded: string[] = [];
      let backed = 0;
      pressEachInStar(domainId, 3.6, capabilities, {}, (member, camera, at) => {
        const { end } = framesUntilSettled(camera, { focusedNodeId: member }, UNPROBED, at, 3.6, 3.6, FRAME_MS);
        crowded.push(...crowdedNames(star).map((c) => `${member}: ${c}`));
        backed += describeLastDialFrame(W, H)!.texts.filter((t) => t.backed && t.id !== null && star.has(t.id) && (t.role === "capability" || t.role === "element")).length;
        return end;
      }, () => void crowded.push(...crowdedNames(star).map((c) => `opened: ${c}`)));
      console.log(`[held names] ${domainId}: ${backed} backed across ${capabilities.length} members`);
      expect(crowded.slice(0, 6)).toEqual([]);
    },
  );

  /**
   * Every name the last frame painted whose glyphs cross another name, a disc not its own, or an
   * element dot grown past its resting radius while the name draws on no backing. A domain's census
   * and reach rows share one slot, so their cross-fade is no crossing.
   */
  function nameBreaches(): string[] {
    const probe = describeLastDialFrame(W, H)!;
    const names = [...probe.texts, ...probe.fadingTexts].filter((n) => n.id !== null);
    const under = (b: Probe["texts"][number]["box"], m: Mark) => Math.hypot(Math.max(b.minX - m.x, 0, m.x - b.maxX), Math.max(b.minY - m.y, 0, m.y - b.maxY)) < m.r - 0.5;
    const breaches: string[] = [];
    names.forEach((n, i) => {
      for (const d of probe.discs) if (d.id !== n.id && under(n.box, d)) breaches.push(`${n.role} ${n.text} on ${d.id}`);
      for (const g of probe.glyphs) if (g.id !== n.id && g.grown && !n.backed && under(n.box, g)) breaches.push(`${n.role} ${n.text} on grown ${g.id}`);
      for (const o of names.slice(i + 1)) {
        if (o.id === n.id && CAPTION_ROLES.has(o.role) && CAPTION_ROLES.has(n.role)) continue;
        const b = n.box;
        if (Math.min(b.maxX, o.box.maxX) > Math.max(b.minX, o.box.minX) && Math.min(b.maxY, o.box.maxY) > Math.max(b.minY, o.box.minY)) breaches.push(`${n.role} ${n.text} on ${o.role} ${o.text}`);
      }
    });
    return breaches;
  }

  describe.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])("the opened %s star at rest", (domainId) => {
    const { capabilities } = domainStarIds(model, domainId);

    it.each([2, 2.5, 3, 3.6])("names every member at zoom %s, a name over its star's grown dots only on a backing and none on a disc or a name", (zoom) => {
      const camera = cameraOn(domainId, {});
      const rest = drawnAtOnce(camera, {}, 0, 1);
      framesUntilSettled(camera, { focusedNodeId: domainId }, UNPROBED, rest.end + FRAME_MS, 1, zoom, 600);
      const { texts, discs } = describeLastDialFrame(W, H)!;
      // The camera here centres the domain rather than framing the star, so only members well in view are asked for.
      const inView = capabilities.filter((id) => discs.some((d) => d.id === id && d.x > INSET_PX && d.x < W - INSET_PX && d.y > INSET_PX && d.y < H - INSET_PX));
      const named = inView.filter((id) => texts.some((t) => t.id === id && t.role === "capability"));
      const backed = texts.filter((t) => t.backed && capabilities.includes(t.id ?? "")).length;
      console.log(`[star names] ${domainId} at zoom ${zoom}: ${named.length} of ${inView.length} in view named, ${backed} backed`);
      expect(inView.filter((id) => !named.includes(id))).toEqual([]);
      expect(nameBreaches().slice(0, 6)).toEqual([]);
    });
  });
});

it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
  "draws the name of each member pressed in the opened %s star clear of grown dots or on its plate, from the press to rest",
  (domainId) => {
    const { capabilities } = domainStarIds(model, domainId);
    const breaches: string[] = [];
    for (const zoom of [2.5, 3.3]) {
      pressEachInStar(domainId, zoom, capabilities, {}, (member, camera, at) => {
        for (let i = 1, now = at; i <= 60; i += 1, now += FRAME_MS) {
          paintFlatGraphFrame(camera(zoom, { focusedNodeId: member, now }), TOKENS);
          const probe = describeLastDialFrame(W, H)!;
          for (const t of probe.texts.filter((x) => x.id === member && x.role === "capability" && !x.backed)) {
            for (const g of probe.glyphs) {
              if (g.grown && Math.hypot(Math.max(t.box.minX - g.x, 0, g.x - t.box.maxX), Math.max(t.box.minY - g.y, 0, g.y - t.box.maxY)) < g.r - 0.5) breaches.push(`${member} at ${zoom}, frame ${i}: on ${g.id}`);
            }
          }
        }
        return at + 60 * FRAME_MS;
      });
    }
    expect(breaches.slice(0, 6)).toEqual([]);
  },
);

it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
  "lets no name, the pressed member's included, hold or gain ink over a disc not its own while a member of the opened %s star is pressed",
  (domainId) => {
    const { capabilities } = domainStarIds(model, domainId);
    const breaches: string[] = [];
    for (const [zoom, free] of [2.5, 3, 3.3, 3.6].flatMap((z) => [{ minX: 0, minY: 0, maxX: W / 2 + 120, maxY: H }, { minX: 0, minY: 0, maxX: W, maxY: H }].map((f) => [z, f] as const))) {
      pressEachInStar(domainId, zoom, capabilities, { freeRect: free }, (member, camera, at) => {
        let before = inksOf(describeLastDialFrame(W, H)!);
        for (let i = 1, now = at; i <= 40; i += 1, now += FRAME_MS) {
          paintFlatGraphFrame(camera(zoom, { focusedNodeId: member, freeRect: free, now }), TOKENS);
          const probe = describeLastDialFrame(W, H)!;
          for (const n of [...probe.texts, ...probe.fadingTexts]) {
            if (n.id === null || n.alpha < (before.get(`${n.role} ${n.id} ${n.side}`) ?? 0)) continue;
            for (const d of probe.discs) {
              if (d.id !== n.id && Math.hypot(Math.max(n.box.minX - d.x, 0, d.x - n.box.maxX), Math.max(n.box.minY - d.y, 0, d.y - n.box.maxY)) < d.r - 0.5) breaches.push(`${member} at ${zoom}, frame ${i}: ${n.role} ${n.text} on ${d.id}`);
            }
          }
          before = inksOf(probe);
        }
        return at + 40 * FRAME_MS;
      });
    }
    expect(breaches.slice(0, 6)).toEqual([]);
  },
);

it("draws a selected element's dot and name at every zoom the reader leaves it at", () => {
  const missing: string[] = [];
  for (const id of model.capabilityOf.keys()) {
    const camera = cameraOn(id, {});
    let now = 0;
    for (const zoom of [4, 2, 1.5, 1, 0.5]) {
      framesUntilSettled(camera, { focusedNodeId: id, reducedMotion: true }, new Set(), now, zoom, zoom, FRAME_MS);
      now += 10_000;
      const probe = describeLastDialFrame(W, H)!;
      if (!probe.glyphs.some((g) => g.id === id)) missing.push(`${id} dot at zoom ${zoom}`);
      if (!probe.texts.some((t) => t.id === id && t.role === "element")) missing.push(`${id} name at zoom ${zoom}`);
    }
  }
  expect(missing.slice(0, 6)).toEqual([]);
});

/** Each admitted name's drawn ink per 16 ms frame from `from` until the motion settles, at a fixed zoom. */
function nameInks(camera: ReturnType<typeof cameraOn>, over: Partial<DialFrameInput>, from: number, zoom: number): { frames: Map<string, number>[]; end: number } {
  const frames: Map<string, number>[] = [];
  for (let i = 0, now = from; i < 400; i += 1, now += FRAME_MS) {
    const result = paintFlatGraphFrame(camera(zoom, { ...over, now }), TOKENS);
    frames.push(paintedInks());
    if (!result.branchMembersAnimating) return { frames, end: now };
  }
  throw new Error("the names never settled");
}

/**
 * Paints a press's path, the camera travelling from the overview's middle to `domainId` at `zoomTo`
 * in the free map `free`, and calls `visit` after each of its frames.
 */
function pressPath(domainId: string, zoomTo: number, visit: (frame: number) => void, free = { minX: 0, minY: 0, maxX: W, maxY: H }): void {
  const e = layout.extent;
  const fit = Math.min((free.maxX - free.minX) / (e.maxX - e.minX), (free.maxY - free.minY) / (e.maxY - e.minY));
  const middle = { x: (free.minX + free.maxX) / 2, y: (free.minY + free.maxY) / 2 };
  const from = { x: (e.minX + e.maxX) / 2, y: (e.minY + e.maxY) / 2 };
  const to = layout.positions.get(domainId)!;
  const worldKey = {};
  const ctx = silentContext();
  const frame = (zoomRatio: number, centre: Point, over: Partial<DialFrameInput>) => {
    const scale = fit * zoomRatio;
    const toScreen = (x: number, y: number): Point => ({ x: middle.x + (x - centre.x) * scale, y: middle.y + (y - centre.y) * scale });
    return cameraOn(null, worldKey, { model, scene }, free)(zoomRatio, { ctx, toScreen, scale, nodeScreen: (id) => { const p = layout.positions.get(id); return p ? toScreen(p.x, p.y) : null; }, ...over });
  };
  let now = 0;
  for (let i = 0; i < 30; i += 1, now += FRAME_MS) paintFlatGraphFrame(frame(1, from, { now }), TOKENS);
  visit(0);
  for (let i = 1; i <= 60; i += 1) {
    const s = (1 - Math.cos(Math.PI * Math.min(1, i / 42))) / 2;
    paintFlatGraphFrame(frame(Math.pow(zoomTo, s), { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s }, { now: now + (i - 1) * FRAME_MS, focusedNodeId: domainId }), TOKENS);
    visit(i);
  }
}

/** Name ink steps of 0.2 or more on a press's path to `domainId` at `zoomTo`. */
function inkJumpsOnTheWay(domainId: string, zoomTo: number): string[] {
  const jumps: string[] = [];
  let before = new Map<string, number>();
  pressPath(domainId, zoomTo, (i) => {
    const after = paintedInks();
    if (i > 0) {
      // A name that comes in over the canvas edge takes its ink at once, as the star-motion spec allows.
      const overEdge = new Set(describeLastDialFrame(W, H)!.texts.filter((t) => t.box.minX <= 0 || t.box.minY <= 0 || t.box.maxX >= W || t.box.maxY >= H).map((t) => `${t.role} ${t.id} ${t.side}`));
      for (const [name, alpha] of after) {
        const was = before.get(name) ?? (overEdge.has(name) ? alpha : 0);
        if (Math.abs(alpha - was) >= 0.2) jumps.push(`frame ${i}: ${name} ${was.toFixed(2)} -> ${alpha.toFixed(2)}`);
      }
    }
    before = after;
  });
  return jumps;
}

/**
 * Every name on a press's path whose ink rises or holds while its glyphs cross a disc not its own,
 * another name doing the same, or an element dot grown past its resting radius while it draws on
 * no backing. A name whose ink falls is on its way out and may be crossed.
 */
function arrivalBreachesOnTheWay(domainId: string, zoomTo: number): string[] {
  const breaches: string[] = [];
  let before = new Map<string, number>();
  pressPath(domainId, zoomTo, (i) => {
    const probe = describeLastDialFrame(W, H)!;
    const key = (t: Probe["texts"][number]) => `${t.role} ${t.id} ${t.side}`;
    const arriving = [...probe.texts, ...probe.fadingTexts].filter((t) => t.id !== null && t.alpha >= (before.get(key(t)) ?? 0));
    const under = (b: Probe["texts"][number]["box"], m: Mark) => Math.hypot(Math.max(b.minX - m.x, 0, m.x - b.maxX), Math.max(b.minY - m.y, 0, m.y - b.maxY)) < m.r - 0.5;
    arriving.forEach((n, k) => {
      for (const d of probe.discs) if (d.id !== n.id && under(n.box, d)) breaches.push(`frame ${i}: ${n.role} ${n.text} on ${d.id}`);
      for (const g of probe.glyphs) if (g.id !== n.id && g.grown && !n.backed && under(n.box, g)) breaches.push(`frame ${i}: ${n.role} ${n.text} on grown ${g.id}`);
      for (const o of arriving.slice(k + 1)) {
        if (o.id === n.id && CAPTION_ROLES.has(o.role) && CAPTION_ROLES.has(n.role)) continue;
        const b = n.box;
        if (Math.min(b.maxX, o.box.maxX) > Math.max(b.minX, o.box.minX) && Math.min(b.maxY, o.box.maxY) > Math.max(b.minY, o.box.minY)) breaches.push(`frame ${i}: ${n.role} ${n.text} on ${o.role} ${o.text}`);
      }
    });
    before = paintedInks();
  });
  return breaches;
}

it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
  "lets a name's ink rise or hold on the way to the pressed %s only where the frame drawn leaves it clear",
  (domainId) => {
    expect(arrivalBreachesOnTheWay(domainId, 3).slice(0, 6)).toEqual([]);
  },
);

/** Ink at which a name stands: it has risen, or has only begun to fall. */
const STANDING_INK = 0.85;

/**
 * Each frame on a press's path to `domainId` at `zoomTo` in the free map `free` in which a member's
 * name begins to rise over a place another member's name stood on at full ink the frame before.
 */
function risesOverStandingNames(domainId: string, zoomTo: number, free: DialFrameInput["freeRect"]): string[] {
  const members = new Set(domainStarIds(model, domainId).capabilities);
  const breaches: string[] = [];
  let before: { id: string; side: number; alpha: number; box: Probe["texts"][number]["box"] }[] = [];
  pressPath(domainId, zoomTo, (i) => {
    const probe = describeLastDialFrame(W, H)!;
    const names = [...probe.texts, ...probe.fadingTexts]
      .filter((t) => t.role === "capability" && t.id !== null && members.has(t.id))
      .map((t) => ({ id: t.id!, side: t.side, alpha: t.alpha, box: { ...t.box } }));
    for (const t of names) {
      if (before.some((o) => o.id === t.id && o.side === t.side)) continue;
      for (const o of before) {
        if (o.id === t.id || o.alpha < STANDING_INK) continue;
        if (Math.min(t.box.maxX, o.box.maxX) - Math.max(t.box.minX, o.box.minX) > 1 && Math.min(t.box.maxY, o.box.maxY) - Math.max(t.box.minY, o.box.minY) > 1) {
          breaches.push(`frame ${i}: ${t.id} rises to ${t.alpha.toFixed(2)} over ${o.id} at ${o.alpha.toFixed(2)}`);
        }
      }
    }
    before = names;
  }, free);
  return breaches;
}

it("lets no member's name rise where another member's name stands while the domain:code-evidence star opens into the narrow free map", () => {
  expect(risesOverStandingNames("domain:code-evidence", 2.6, NARROW_FREE)).toEqual([]);
});

describe("a name's drawn ink across frames", () => {
  it.each(["domain:human-workbench", "domain:code-evidence", "domain:agent-access"])(
    "changes by less than 0.2 a frame while the %s star opens and a member is pressed",
    (domainId) => {
      const member = domainStarIds(model, domainId).capabilities[0]!;
      const camera = cameraOn(domainId, {});
      const rest = nameInks(camera, {}, 0, 3.6);
      const opened = nameInks(camera, { focusedNodeId: domainId }, rest.end + FRAME_MS, 3.6);
      const pressed = nameInks(camera, { focusedNodeId: member }, opened.end + FRAME_MS, 3.6);
      const frames = [rest.frames.at(-1)!, ...opened.frames, ...pressed.frames];
      const jumps: string[] = [];
      for (let i = 1; i < frames.length; i += 1) {
        for (const [name, alpha] of frames[i]!) {
          const was = frames[i - 1]!.get(name) ?? 0;
          if (Math.abs(alpha - was) >= 0.2) jumps.push(`frame ${i}: ${name} ${was.toFixed(2)} -> ${alpha.toFixed(2)}`);
        }
      }
      expect(jumps.slice(0, 6)).toEqual([]);
    },
  );

  it.each(["domain:code-evidence", "domain:agent-access"])(
    "changes by less than 0.2 a frame while the camera travels to the pressed %s, a name that leaves the admitted set included",
    (domainId) => {
      expect(inkJumpsOnTheWay(domainId, 4.5).slice(0, 6)).toEqual([]);
    },
  );

  it("takes its ink at once under reduced motion", () => {
    const camera = cameraOn("domain:code-evidence", {});
    nameInks(camera, { reducedMotion: true }, 0, 3.6);
    const opened = nameInks(camera, { reducedMotion: true, focusedNodeId: "domain:code-evidence" }, 10_000, 3.6);
    expect([...opened.frames[0]!]).toEqual([...opened.frames.at(-1)!]);
  });
});

describe("the resting overview", () => {
  const sweep = [0.5, 0.7, 1, 1.4, 2, 2.8, 4, 5.6, 8];

  it("lets no mark or name crowd an admitted name, and zooming in keeps every capability name still well in view", () => {
    let named = new Set<string>();
    for (const { zoom, texts, discs } of restingFrames(cameraOn(null, {}), sweep)) {
      expect(texts.filter((t) => t.room !== 1).map((t) => t.text), `zoom ${zoom}`).toEqual([]);
      const inView = new Set(discs.filter((d) => d.x > INSET_PX && d.x < W - INSET_PX && d.y > INSET_PX && d.y < H - INSET_PX).map((d) => d.id));
      const now = new Set(texts.filter((t) => t.role === "capability").map((t) => t.id!));
      expect([...named].filter((id) => inView.has(id) && !now.has(id)), `zoom ${zoom} drops no name the zoom below drew`).toEqual([]);
      named = now;
    }
  });

  it.each([["closed", {}], ["open", { contextAlphas: new Map([...layout.positions.keys()].map((id) => [id, 1])) }]] as const)(
    "with the dock %s draws no domain caption over a disc not its own at any zoom",
    (_, dock) => {
      const camera = cameraOn(null, {});
      const onDiscs: string[] = [];
      let now = 0;
      for (const zoom of sweep) {
        framesUntilSettled(camera, dock, new Set(), now, zoom, zoom, FRAME_MS);
        now += 10_000;
        const { texts, discs } = describeLastDialFrame(W, H)!;
        for (const t of texts.filter((n) => CAPTION_ROLES.has(n.role))) {
          for (const d of discs) {
            if (d.id !== t.id && Math.hypot(Math.max(t.box.minX - d.x, 0, d.x - t.box.maxX), Math.max(t.box.minY - d.y, 0, d.y - t.box.maxY)) < d.r - 0.5) onDiscs.push(`zoom ${zoom}: ${t.role} ${t.id} on ${d.id}`);
          }
        }
      }
      expect(onDiscs.slice(0, 6)).toEqual([]);
    },
  );

  it("lets no mark or name crowd an admitted name on a 1,800-concept map", () => {
    const big = syntheticModel(12, 20, 6);
    const world = { model: big, scene: placedScene(big) };
    for (const { zoom, texts } of restingFrames(cameraOn("domain:d3", {}, world), [2, 4])) {
      expect(texts.filter((t) => t.room !== 1).map((t) => t.text), `zoom ${zoom}`).toEqual([]);
    }
  });
});

/**
 * Every frame on a path to `domainId`'s star of `world` in `free`, the camera easing to `zoomTo` and
 * then panning up to `panPx` around it, in which a member's capability name begins rising after
 * another member's name under it began fading: the place is handed over, so the second waits for the
 * first to go. A swap that begins in one frame is admission trading a zoom step's names, not a hand-over.
 */
function handOverBreaches(domainId: string, free: { minX: number; minY: number; maxX: number; maxY: number }, zoomTo: number, panPx: number, world = { model, scene }): string[] {
  const members = new Set(domainStarIds(world.model, domainId).capabilities);
  const graph = world.scene.graph!;
  const e = graph.extent;
  const fit = Math.min((free.maxX - free.minX) / (e.maxX - e.minX), (free.maxY - free.minY) / (e.maxY - e.minY));
  const centre = graph.positions.get(domainId)!;
  const middle = { x: (free.minX + free.maxX) / 2, y: (free.minY + free.maxY) / 2 };
  const camera = cameraOn(domainId, {}, world, free);
  const breaches: string[] = [];
  let before = new Map<string, number>();
  let trend = new Map<string, number>();
  const since = new Map<string, number>();
  for (let i = 0, now = 0; i < 260; i += 1, now += FRAME_MS) {
    const zoom = Math.pow(zoomTo, (1 - Math.cos(Math.PI * Math.min(1, i / 36))) / 2);
    const turn = Math.max(0, i - 36) / 50;
    const pan = { x: Math.sin(turn) * panPx, y: Math.sin(turn * 0.7) * panPx * 0.6 };
    const scale = fit * zoom;
    const toScreen = (x: number, y: number): Point => ({ x: middle.x + pan.x + (x - centre.x) * scale, y: middle.y + pan.y + (y - centre.y) * scale });
    const nodeScreen = (id: string) => { const p = graph.positions.get(id); return p ? toScreen(p.x, p.y) : null; };
    paintFlatGraphFrame(camera(zoom, { toScreen, nodeScreen, scale, now, focusedNodeId: domainId }), TOKENS);
    const probe = describeLastDialFrame(W, H)!;
    const names = [...probe.texts, ...probe.fadingTexts].filter((t) => t.role === "capability" && t.id !== null && members.has(t.id));
    const key = (t: (typeof names)[number]) => `${t.id} ${t.side}`;
    const signs = new Map<string, number>();
    for (const t of names) {
      const sign = Math.sign(t.alpha - (before.get(key(t)) ?? 0));
      if (!before.has(key(t)) || sign !== trend.get(key(t))) since.set(key(t), i);
      signs.set(key(t), sign);
    }
    for (const t of names) {
      if (signs.get(key(t))! <= 0) continue;
      for (const o of names) {
        if (o.id === t.id || signs.get(key(o))! >= 0 || since.get(key(t))! <= since.get(key(o))!) continue;
        if (Math.min(t.box.maxX, o.box.maxX) - Math.max(t.box.minX, o.box.minX) > 1 && Math.min(t.box.maxY, o.box.maxY) - Math.max(t.box.minY, o.box.minY) > 1) {
          breaches.push(`frame ${i}: ${t.id} rises to ${t.alpha.toFixed(2)} over ${o.id} fading at ${o.alpha.toFixed(2)}`);
        }
      }
    }
    before = new Map(names.map((t) => [key(t), t.alpha]));
    trend = signs;
  }
  return breaches;
}

/**
 * A thirteen-member star whose zoom steps admit a member's name where another member's name, crowded
 * a frame before by a growing dot, is already fading out.
 */
const handOverWorld = (() => {
  const m = syntheticModel(4, 13, 3);
  return { model: m, scene: placedScene(m) };
})();

describe("an opened star's member names while the camera pans the narrow free map", () => {
  alsoOnWitnessedShape(() => {
    it.each([[2.2, 40], [2.2, 120], [3, 40]])(
      "hand a place over at zoom %s and a %s px pan: a member's name begins rising only once no other member's name under it is fading",
      (zoom, pan) => {
        expect(handOverBreaches("domain:human-workbench", NARROW_FREE, zoom, pan).slice(0, 6)).toEqual([]);
      },
    );
  });

  it.each([[2.2, 40], [2.2, 120], [3, 40]])(
    "hand a place over on a synthetic star at zoom %s and a %s px pan: a name a zoom step admits waits for the name still leaving its place",
    (zoom, pan) => {
      expect(handOverBreaches("domain:d2", NARROW_FREE, zoom, pan, handOverWorld).slice(0, 6)).toEqual([]);
    },
  );
});

describe("an open star in a rebuilt world", () => {
  it("names each star's members clear of the discs of the world it draws, whatever the last world painted", () => {
    // Each world counts its frames from 1, so a world that paints once leaves state stamped with the
    // same frame number the next world's first frame carries.
    const over: string[] = [];
    const pad = TOKENS.paint.namePadPx;
    for (const domainId of ["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"]) {
      const { capabilities } = domainStarIds(model, domainId);
      for (const lastFrames of [1, 2]) {
        const last = cameraOn(domainId, {});
        for (let i = 0; i < lastFrames; i += 1) paintFlatGraphFrame(last(2.5, { focusedNodeId: domainId, now: i * FRAME_MS }), TOKENS);
        const rebuilt = cameraOn(capabilities[0]!, {});
        paintFlatGraphFrame(rebuilt(2.2, { focusedNodeId: domainId, now: 10 * FRAME_MS }), TOKENS);
        const { texts, discs } = describeLastDialFrame(W, H)!;
        for (const t of texts) {
          if (t.role !== "capability" || !capabilities.includes(t.id ?? "")) continue;
          for (const m of discs) {
            if (m.id === t.id || m.id === null) continue;
            const dx = Math.max(t.box.minX + pad - m.x, 0, m.x - (t.box.maxX - pad));
            const dy = Math.max(t.box.minY + pad - m.y, 0, m.y - (t.box.maxY - pad));
            if (Math.hypot(dx, dy) - m.r <= -0.5) over.push(`${domainId} after ${lastFrames}: ${t.id} over ${m.id}`);
          }
        }
      }
    }
    expect(over).toEqual([]);
  });
});
