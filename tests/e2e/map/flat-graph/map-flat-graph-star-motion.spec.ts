import { expect, test, type Page } from "@playwright/test";

import { canvasBox, elementsByContainer, openDogfoodFlat, readDial, settleSelection } from "./domain-star";

/** The fastest any mark of an opening star may change its radius, in px per ms (2 px per 60 Hz frame). */
const RADIUS_PX_PER_MS = 0.12;
/** The largest zoom step per 60 Hz frame, as a share of the zoom. */
const ZOOM_STEP_PER_FRAME = 0.08;
/** The largest radius step any mark takes in one drawn frame, however long the frame took, in px. */
const RADIUS_STEP_PX = 3.4;
/** The largest change of a name's drawn ink per 60 Hz frame. */
const NAME_INK_STEP_PER_FRAME = 0.2;
const FRAME_MS = 1000 / 60;
/** The press shows on the map by this animation frame after it. */
const FIRST_FRAME = 3;
const OVERLAP_PX = 0.5;
/** A retarget lands this far into an opening. */
const RETARGET_AFTER_MS = 150;

/** A mark: id, centre, radius, and whether it is an element dot grown past its resting radius (a disc reads false). */
type SampledMark = [string, number, number, number, boolean, boolean];
/** A name: id, role, glyph box, ink, whether it draws on a backing, and the side of its mark it stands on. */
type SampledName = [string, string, number, number, number, number, number, boolean, number];
/** `t` is the sampler's frame, `drawn` the frame time of the map frame it read; steps are timed by `drawn`. */
type Sample = { t: number; drawn: number; zoom: number; w: number; h: number; marks: SampledMark[]; names: SampledName[] };

/**
 * The resting overview a fresh load draws with the dock closed: these title and caption rows, and a
 * capability name count within the bounds. A load lays the map out from the text it measures, so
 * wider text moves the fit and the count from load to load; a round trip keeps a load's count.
 * Measured 2026-12-16 on macOS: 22 on every load, 20 to 23 with the measure 4 % narrower to 6 %
 * wider; Linux CI has set up to two names apart from macOS.
 */
const OVERVIEW_TITLES: readonly string[] = [
  "domain domain:agent-access",
  "domain domain:code-evidence",
  "domain domain:human-workbench",
  "domain domain:meaning-layer",
  "project project:ontology-atlas",
  "units domain:agent-access",
  "units domain:code-evidence",
  "units domain:human-workbench",
  "units domain:meaning-layer",
];
const OVERVIEW_CAPABILITY_NAMES: Record<string, { fewest: number; most: number }> = {
  "1410x840": { fewest: 12, most: 25 },
};

/** A domain's census and reach rows share one slot under its name, so their cross-fade is no crossing. */
const CAPTION_ROLES = new Set(["units", "status"]);
/**
 * A crossing (name on name, name on a disc not its own, unbacked name on a grown dot) is excused in a
 * painted frame when at least one name of the pair has less ink than in the painted frame before, and
 * that pair's crossing run lasts at most this many painted frames in a row, or, where the map paints
 * faster than 60 Hz, no longer than this many 60 Hz frames take. So a name that starts to fall when
 * crossed and recovers once the two part is fine, as is a name on its way out; a name that holds or
 * gains ink while crossed is a defect in that frame; a longer run is a defect for all its frames. The
 * first frame of a run is not asked for falling ink: a name answers a mark that grew into it in the
 * frame after. Two copies of one concept's name trading sides follow the same rule. A name leaves at
 * its pace in time, not per frame: at 120 Hz one leaving from full ink is crossed for about fourteen
 * painted frames, the seven a 60 Hz map paints in that time.
 */
const CROSSING_RUN_FRAMES = 10;
/** Ink below this is gone. */
const GONE_INK = 0.05;
/**
 * A disc of the star that leaves for this many painted frames or fewer while in view and comes back
 * vanished and popped: one paint owner draws every frame, so a disc leaves only by panning out. An
 * element dot may fade out under its capability's disc and back, so dots are not asked.
 */
const BLINK_FRAMES = 3;
/**
 * How far past the view the Flat frame still draws a mark (`CULL_PX` in `flat-graph/frame/state.ts`): a disc
 * counts as in view only this far inside, so a camera step that carries an edge disc past the cull is no blink.
 */
const CULL_PX = 80;

interface Motion {
  radiusPxPerMs: number;
  worst: string;
  radiusStepPx: number;
  inkStep: number;
  worstInk: string;
  /** Names of the watched star drawn once the motion settles, and how many of them draw on a backing. */
  restNames: number;
  backedNames: number;
  zoomStep: number;
  overlapFrames: number;
  overlapPairs: string[];
  /** Frames with a name over another name or over a capability or domain disc not its own. */
  nameFrames: number;
  namePairs: string[];
  /** Frames with a name off its backing over an element dot grown past its resting radius. */
  dotFrames: number;
  dotPairs: string[];
  /** Crossings already drawn in the overview's last frame before a press from it, which the press does not own, skipped until they part. */
  standing: string[];
  firstFrameMs: number;
  /** The animation frame after the press that first changed the map. */
  firstFrame: number;
  /** The longest of the first three frame intervals after the press, and the median interval, in ms. */
  pressFrameMs: number;
  medianFrameMs: number;
  totalMs: number;
  zoomReversals: number;
  radiusReversals: string[];
  /** Discs of the star a painted frame left out while the frames either side drew them in view. */
  blinks: string[];
  /** Names a painted frame drew off their plate over a grown dot when the frame before drew them on it. */
  plateDrops: string[];
}

/** Samples the drawn marks in `ids` on every animation frame until `stopSampling`. */
async function startSampling(page: Page, ids: readonly string[]): Promise<void> {
  await page.evaluate((watched) => {
    const w = window as unknown as { __starSamples: Sample[]; __starSampling: boolean; __starPressAt: number | null };
    const keep = new Set(watched);
    w.__starSamples = [];
    w.__starSampling = true;
    w.__starPressAt = null;
    addEventListener("pointerdown", () => { w.__starPressAt ??= performance.now(); }, { capture: true, once: true });
    addEventListener("keydown", () => { w.__starPressAt ??= performance.now(); }, { capture: true, once: true });
    const tick = (t: number) => {
      type Box = { minX: number; maxX: number; minY: number; maxY: number };
      type Text = { id: string; role: string; box: Box; alpha: number; backed: boolean; side: number };
      const d = window.__atlasMap!.dial!() as { drawnAt: number; zoomRatio: number; discs: { id: string | null; x: number; y: number; r: number }[]; glyphs: { id: string | null; x: number; y: number; r: number; grown: boolean }[]; texts: Text[]; fadingTexts: Text[] };
      const canvas = document.querySelector<HTMLCanvasElement>("[data-testid='ontology-map-canvas']")!;
      w.__starSamples.push({
        t, drawn: d.drawnAt, zoom: d.zoomRatio, w: canvas.clientWidth, h: canvas.clientHeight,
        marks: [
          ...d.discs.filter((m) => m.id !== null && keep.has(m.id)).map((m): SampledMark => [m.id!, m.x, m.y, m.r, false, true]),
          ...d.glyphs.filter((m) => m.id !== null && keep.has(m.id)).map((m): SampledMark => [m.id!, m.x, m.y, m.r, m.grown, false]),
        ],
        // A name no longer admitted is still painted while its ink runs out, so it is read like any other.
        names: [...d.texts, ...d.fadingTexts].filter((n) => keep.has(n.id)).map((n): SampledName => [n.id, n.role, n.box.minX, n.box.maxX, n.box.minY, n.box.maxY, n.alpha, n.backed, n.side]),
      });
      if (w.__starSampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ids);
}

async function stopSampling(page: Page): Promise<{ samples: Sample[]; pressAt: number }> {
  await settleSelection(page);
  return page.evaluate(() => new Promise<{ samples: Sample[]; pressAt: number }>((resolve) => {
    const w = window as unknown as { __starSamples: Sample[]; __starSampling: boolean; __starPressAt: number | null };
    requestAnimationFrame(() => requestAnimationFrame(() => {
      w.__starSampling = false;
      resolve({ samples: w.__starSamples, pressAt: w.__starPressAt ?? Number.NaN });
    }));
  }));
}

/**
 * Every frame-to-frame figure the limits read, normalised by the measured frame time. A backed name
 * (one held in place with no side clear of the marks) draws on the canvas ground, so it is checked
 * against other names, not against marks.
 */
/** One crossing in a frame: its pair, whether it is an unbacked name on a grown dot, and whether a name of the pair lost ink since the painted frame before. */
type Crossing = { pair: string; dot: boolean; falling: boolean };

const nameKey = ([id, role, , , , , , , side]: SampledName): string => `${role} ${id} ${side}`;

/**
 * Every name of `group` drawn over another name, over a disc not its own, or off its backing over a
 * grown element dot, in `now`. A domain's census and reach rows share one slot, so their cross-fade
 * is no crossing; a name whose ink is gone crosses nothing.
 */
function crossingsOf(now: Sample, before: Sample | null, group: ReadonlySet<string>): Crossing[] {
  const marks = now.marks.filter(([id]) => group.has(id));
  const names = now.names.filter(([id, , , , , , alpha]) => group.has(id) && alpha >= GONE_INK);
  const inkBefore = new Map((before?.names ?? []).map((n) => [nameKey(n), n[6]]));
  const falls = (n: SampledName) => n[6] < (inkBefore.get(nameKey(n)) ?? -1);
  const out: Crossing[] = [];
  for (let a = 0; a < names.length; a += 1) {
    const [ia, ra, minX, maxX, minY, maxY, , backed] = names[a]!;
    for (const [im, x, y, r, grown, disc] of marks) {
      if (im === ia || (!disc && (!grown || backed))) continue;
      const gap = Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minY - y, 0, y - maxY));
      if (gap < r - OVERLAP_PX) out.push({ pair: `${ra} ${ia} on ${im}`, dot: !disc, falling: falls(names[a]!) });
    }
    for (let b = a + 1; b < names.length; b += 1) {
      const [ib, rb, bMinX, bMaxX, bMinY, bMaxY] = names[b]!;
      if (ib === ia && CAPTION_ROLES.has(ra) && CAPTION_ROLES.has(rb)) continue;
      if (Math.min(maxX, bMaxX) > Math.max(minX, bMinX) && Math.min(maxY, bMaxY) > Math.max(minY, bMinY)) {
        const pair = [`${ra} ${ia} ${names[a]![8]}`, `${rb} ${ib} ${names[b]![8]}`].sort().join(" on ");
        out.push({ pair, dot: false, falling: falls(names[a]!) || falls(names[b]!) });
      }
    }
  }
  return out;
}

function motionOf({ samples, pressAt }: { samples: Sample[]; pressAt: number }, groups: readonly ReadonlySet<string>[], fromOverview: boolean): Motion {
  let radiusPxPerMs = 0;
  let worst = "";
  let radiusStepPx = 0;
  let inkStep = 0;
  let worstInk = "";
  let zoomStep = 0;
  let overlapFrames = 0;
  const overlapPairs = new Set<string>();
  let nameFrames = 0;
  const namePairs = new Set<string>();
  let dotFrames = 0;
  const dotPairs = new Set<string>();
  let firstChange = Number.NaN;
  let lastChange = Number.NaN;
  let zoomSign = 0;
  let zoomReversals = 0;
  const radiusSign = new Map<string, number>();
  const radiusReversals = new Set<string>();
  const prePress = samples.filter((s) => s.t < pressAt);
  const standing = new Set(fromOverview && prePress.length > 0 ? groups.flatMap((group) => crossingsOf(prePress.at(-1)!, null, group).map((c) => c.pair)) : []);
  const standingSeen = [...standing];
  // A sample that repeats the one before is the same painted frame, judged once.
  const painted: Sample[] = [];
  const paintedAt: number[] = [];
  let lastPainted = "";
  for (const sample of samples) {
    const signature = JSON.stringify([sample.zoom, sample.marks, sample.names]);
    paintedAt.push(signature === lastPainted ? -1 : painted.length);
    if (signature !== lastPainted) painted.push(sample);
    lastPainted = signature;
  }
  const blinks = new Set<string>();
  const plateDrops = new Set<string>();
  const inView = (s: Sample, [, x, y, r]: SampledMark) => x - r > CULL_PX && y - r > CULL_PX && x + r < s.w - CULL_PX && y + r < s.h - CULL_PX;
  // From the first sample: the frame that takes the press can begin before the pointer event's own time.
  for (let f = 1; f < painted.length; f += 1) {
    const now = painted[f]!;
    const before = painted[f - 1]!;
    const at = `${Math.round(now.t - pressAt)} ms, zoom ${now.zoom.toFixed(2)}`;
    // A disc drawn in view before this frame and missing from it is looked for in the next few: O(marks² × BLINK_FRAMES) per frame.
    for (const mark of before.marks) {
      if (!mark[5] || !inView(before, mark) || now.marks.some(([id]) => id === mark[0])) continue;
      const back = painted.slice(f + 1, f + 1 + BLINK_FRAMES).findIndex((later) => later.marks.some((m) => m[0] === mark[0] && inView(later, m)));
      if (back >= 0) blinks.add(`${mark[0]} gone ${back + 1} frames at ${at}`);
    }
    const plated = new Set(before.names.filter((n) => n[7]).map(nameKey));
    const grownDots = now.marks.filter(([, , , , grown]) => grown);
    for (const n of now.names) {
      if (n[7] || n[6] < GONE_INK || !plated.has(nameKey(n))) continue;
      const [id, , minX, maxX, minY, maxY] = n;
      const dot = grownDots.find(([im, x, y, r]) => im !== id && Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minY - y, 0, y - maxY)) < r - OVERLAP_PX);
      if (dot) plateDrops.add(`${nameKey(n)} over ${dot[0]} at ${at}`);
    }
  }
  /** Per painted frame from the press on, its map frame time and its crossings in each group, the standing ones left out. */
  const judged: { at: string; drawn: number; crossings: Crossing[] }[] = [];
  for (let i = 0; i < samples.length; i += 1) {
    const now = samples[i]!;
    const at = `${Math.round(now.t - pressAt)} ms, zoom ${now.zoom.toFixed(2)}`;
    const stillStanding = new Set<string>();
    for (const group of groups) {
      const marks = now.marks.filter(([id]) => group.has(id));
      let pairs = 0;
      for (let a = 0; a < marks.length; a += 1) {
        for (let b = a + 1; b < marks.length; b += 1) {
          const [ia, xa, ya, ra] = marks[a]!;
          const [ib, xb, yb, rb] = marks[b]!;
          if (Math.hypot(xa - xb, ya - yb) < ra + rb - OVERLAP_PX) {
            pairs += 1;
            overlapPairs.add(`${ia} x ${ib} (${Math.hypot(xa - xb, ya - yb).toFixed(1)} < ${ra.toFixed(1)} + ${rb.toFixed(1)} at ${Math.round(now.t - pressAt)} ms, zoom ${now.zoom.toFixed(2)})`);
          }
        }
      }
      if (pairs > 0) overlapFrames += 1;
    }
    // Names are judged from the last frame before the press on: what stood before it is the overview's.
    if (i >= prePress.length - 1 && paintedAt[i] !== -1) {
      const f = paintedAt[i]!;
      const crossings: Crossing[] = [];
      for (const group of groups) {
        for (const c of crossingsOf(now, f > 0 ? painted[f - 1]! : null, group)) {
          if (standing.has(c.pair)) stillStanding.add(c.pair);
          else crossings.push(c);
        }
      }
      judged.push({ at, drawn: now.drawn, crossings });
      for (const pair of standing) if (!stillStanding.has(pair)) standing.delete(pair);
    }
    if (i === 0) continue;
    const before = samples[i - 1]!;
    // Timed by the map frames the two samples read: a sampler woken before the map in its frame reads the
    // map's previous frame, so its own frame interval can be half or double the time that frame stepped.
    const dt = now.drawn - before.drawn;
    if (!(dt > 0)) continue;
    let changed = Math.abs(now.zoom - before.zoom) > 1e-6;
    const step = Math.exp(Math.abs(Math.log(now.zoom / before.zoom)) * (FRAME_MS / dt)) - 1;
    zoomStep = Math.max(zoomStep, step);
    if (Math.abs(now.zoom - before.zoom) > 1e-6) {
      const sign = Math.sign(now.zoom - before.zoom);
      if (zoomSign !== 0 && sign !== zoomSign) zoomReversals += 1;
      zoomSign = sign;
    }
    const was = new Map(before.marks.map(([id, , , r]) => [id, r]));
    for (const [id, , , r] of now.marks) {
      const prior = was.get(id);
      if (prior === undefined || Math.abs(r - prior) < 1e-3) continue;
      changed = true;
      // The map steps a mark by its own frame's time, never less than one 60 Hz frame; the sampler's
      // animation frames may fall closer together than the map's, so a step is read over at least one.
      const speed = Math.abs(r - prior) / Math.max(dt, FRAME_MS);
      if (speed > radiusPxPerMs) {
        radiusPxPerMs = speed;
        worst = `${id} ${prior.toFixed(2)} -> ${r.toFixed(2)} px in ${dt.toFixed(1)} ms at ${Math.round(now.t - pressAt)} ms`;
      }
      radiusStepPx = Math.max(radiusStepPx, Math.abs(r - prior));
      const sign = Math.sign(r - prior);
      const seen = radiusSign.get(id) ?? 0;
      if (seen !== 0 && sign !== seen && Math.abs(r - prior) > 0.05) radiusReversals.add(id);
      radiusSign.set(id, sign);
    }
    // A name that was not drawn the frame before arrives from no ink, unless it comes in over the canvas edge.
    // A name that changes side fades out where it stood and in where it goes, so each side is its own name here.
    const inkWas = new Map(before.names.map(([id, role, , , , , alpha, , side]) => [`${role} ${id} ${side}`, alpha]));
    for (const [id, role, minX, maxX, minY, maxY, alpha, , side] of now.names) {
      const prior = inkWas.get(`${role} ${id} ${side}`) ?? (minX > 0 && minY > 0 && maxX < now.w && maxY < now.h ? 0 : alpha);
      const step = Math.abs(alpha - prior) * (FRAME_MS / Math.max(dt, FRAME_MS));
      if (step > inkStep) {
        inkStep = step;
        worstInk = `${role} ${id} ${prior.toFixed(2)} -> ${alpha.toFixed(2)} in ${dt.toFixed(1)} ms at ${Math.round(now.t - pressAt)} ms`;
      }
    }
    if (changed) {
      if (Number.isNaN(firstChange)) firstChange = now.t;
      lastChange = now.t;
    }
  }
  // A pair's crossing run: the painted frames in a row it crosses in. O(painted frames × crossings).
  const runStart = new Map<string, number>();
  const defects = judged.map(() => [] as Crossing[]);
  for (let f = 0; f < judged.length; f += 1) {
    const crossing = new Set(judged[f]!.crossings.map((c) => c.pair));
    for (const pair of [...runStart.keys()]) if (!crossing.has(pair)) runStart.delete(pair);
    for (const c of judged[f]!.crossings) {
      if (!runStart.has(c.pair)) runStart.set(c.pair, f);
      const start = runStart.get(c.pair)!;
      if (f - start + 1 > CROSSING_RUN_FRAMES && judged[f]!.drawn - judged[start]!.drawn > (CROSSING_RUN_FRAMES - 1) * FRAME_MS) {
        for (let g = start; g <= f; g += 1) for (const d of judged[g]!.crossings) if (d.pair === c.pair && !defects[g]!.includes(d)) defects[g]!.push(d);
      } else if (!c.falling && f > start) defects[f]!.push(c);
    }
  }
  defects.forEach((list, f) => {
    if (list.some((c) => !c.dot)) nameFrames += 1;
    if (list.some((c) => c.dot)) dotFrames += 1;
    for (const c of list) (c.dot ? dotPairs : namePairs).add(`${c.pair} at ${judged[f]!.at}`);
  });
  const gaps = samples.slice(1).map((s, i) => [s.t, s.t - samples[i]!.t] as const);
  const afterPress = gaps.filter(([t]) => t > pressAt).slice(0, 3).map(([, gap]) => gap);
  const sorted = gaps.map(([, gap]) => gap).sort((a, b) => a - b);
  const rest = samples.at(-1)?.names.filter(([id]) => groups.some((g) => g.has(id))) ?? [];
  return {
    pressFrameMs: Math.max(0, ...afterPress), medianFrameMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
    restNames: rest.length, backedNames: rest.filter(([, , , , , , , backed]) => backed).length,
    radiusPxPerMs, worst, radiusStepPx, inkStep, worstInk, zoomStep, overlapFrames, overlapPairs: [...overlapPairs].slice(0, 6), nameFrames, namePairs: [...namePairs].slice(0, 6), dotFrames, dotPairs: [...dotPairs].slice(0, 6), standing: standingSeen,
    firstFrameMs: firstChange - pressAt, firstFrame: samples.filter((s) => s.t > pressAt && s.t <= firstChange).length, totalMs: lastChange - pressAt, zoomReversals, radiusReversals: [...radiusReversals].slice(0, 6),
    blinks: [...blinks].slice(0, 6), plateDrops: [...plateDrops].slice(0, 6),
  };
}

function report(name: string, m: Motion): string {
  return `[star-motion] ${name}: radius ${m.radiusPxPerMs.toFixed(3)} px/ms (${m.worst}), radius step ${m.radiusStepPx.toFixed(2)} px, name ink step ${m.inkStep.toFixed(3)} (${m.worstInk}), zoom step ${(m.zoomStep * 100).toFixed(1)} % per frame, `
    + `${m.overlapFrames} frames with overlaps ${m.overlapPairs.join(", ")}, ${m.nameFrames} frames with names on names or discs ${m.namePairs.join(", ")}, ${m.dotFrames} frames with unbacked names on grown dots ${m.dotPairs.join(", ")}, crossings standing before the press ${m.standing.join(", ") || "none"}, first frame ${m.firstFrameMs.toFixed(0)} ms (frame ${m.firstFrame}; press frames up to ${m.pressFrameMs.toFixed(1)} ms against a median ${m.medianFrameMs.toFixed(1)} ms), total ${m.totalMs.toFixed(0)} ms, `
    + `zoom reversals ${m.zoomReversals}, radius reversals ${m.radiusReversals.join(", ") || "none"}, names at rest ${m.restNames} (${m.backedNames} backed), `
    + `discs gone for a frame ${m.blinks.join(", ") || "none"}, plates dropped over grown dots ${m.plateDrops.join(", ") || "none"}`;
}

function expectSmooth(name: string, m: Motion, opening: boolean): void {
  const said = report(name, m);
  console.log(said);
  expect.soft(m.radiusPxPerMs, `${name}: no radius changes faster than the limit: ${said}`).toBeLessThanOrEqual(RADIUS_PX_PER_MS);
  expect.soft(m.radiusStepPx, `${name}: no radius steps further in one frame than the limit: ${said}`).toBeLessThanOrEqual(RADIUS_STEP_PX);
  expect.soft(m.inkStep, `${name}: no name's ink changes faster than the limit: ${said}`).toBeLessThan(NAME_INK_STEP_PER_FRAME);
  expect.soft(m.zoomStep, `${name}: no zoom step past the limit: ${said}`).toBeLessThanOrEqual(ZOOM_STEP_PER_FRAME);
  expect.soft(m.overlapFrames, `${name}: no frame draws two marks of the star over each other: ${said}`).toBe(0);
  expect.soft(m.nameFrames, `${name}: no frame draws a name whose ink rises or holds over another name or over a disc not its own: ${said}`).toBe(0);
  expect.soft(m.dotFrames, `${name}: no frame draws a name whose ink rises or holds off its backing over an element dot grown past its resting radius: ${said}`).toBe(0);
  expect.soft(m.firstFrame, `${name}: the press shows at once: ${said}`).toBeLessThanOrEqual(FIRST_FRAME);
  expect.soft(m.blinks, `${name}: no disc of the star leaves for a frame and comes back: ${said}`).toEqual([]);
  expect.soft(m.plateDrops, `${name}: no name drops its plate while a grown dot crosses it: ${said}`).toEqual([]);
  if (opening) {
    expect.soft(m.restNames, `${name}: the opened star keeps names at rest: ${said}`).toBeGreaterThan(0);
    expect.soft(m.zoomReversals, `${name}: the zoom never turns back while the star opens: ${said}`).toBe(0);
    expect.soft(m.radiusReversals, `${name}: no radius turns back while the star opens: ${said}`).toEqual([]);
  }
}

async function press(page: Page, id: string): Promise<void> {
  const at = [...(await readDial(page)).discs].find((d) => d.id === id);
  expect(at, `${id} is drawn to press`).toBeDefined();
  const box = await canvasBox(page);
  await page.mouse.click(box.x + at!.x, box.y + at!.y);
}

/**
 * Presses the first of `ids` drawn in view, reading where it is drawn and pressing it in the same
 * animation frame: the camera is moving, and a press a frame later would land beside the mark.
 */
async function pressWhileMoving(page: Page, ids: readonly string[]): Promise<string> {
  const pressed = await page.evaluate((wanted) => new Promise<string | null>((resolve) => {
    requestAnimationFrame(() => {
      const canvas = document.querySelector<HTMLCanvasElement>("[data-testid='ontology-map-canvas']")!;
      const rect = canvas.getBoundingClientRect();
      const { discs } = window.__atlasMap!.dial!() as { discs: { id: string | null; x: number; y: number }[] };
      const target = wanted
        .map((id) => discs.find((d) => d.id === id && d.x > 0 && d.y > 0 && d.x < rect.width && d.y < rect.height))
        .find((d) => d !== undefined);
      if (!target) return resolve(null);
      const at = { clientX: rect.left + target.x, clientY: rect.top + target.y, pointerId: 1, pointerType: "mouse", isPrimary: true, bubbles: true, cancelable: true, button: 0 };
      canvas.dispatchEvent(new PointerEvent("pointerdown", { ...at, buttons: 1 }));
      canvas.dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }));
      resolve(target.id);
    });
  }), ids);
  expect(pressed, `one of ${ids.join(", ")} is drawn in view to press`).not.toBeNull();
  return pressed!;
}

async function selected(page: Page, id: string | null): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.__atlasMap!.selection().nodeId)).toBe(id);
}

// The widest free map (the wider window, dock closed) and the narrowest (the laptop window, dock
// open): the dock and the width only shrink the free map the star opens across.
for (const { viewport, dock } of [{ viewport: { width: 1410, height: 840 }, dock: false }, { viewport: { width: 1280, height: 800 }, dock: true }]) {
  test(`at ${viewport.width}x${viewport.height} with the agent dock ${dock ? "open" : "closed"}, a domain's star opens, retargets and closes with every mark and the zoom moving smoothly and never overlapping`, async ({ page }) => {
    test.setTimeout(600_000);
    await openDogfoodFlat(page, viewport, dock);
    const elementsOf = await elementsByContainer(page);
    const clusters = (await readDial(page)).clusters;
    if (!dock) {
      await settleSelection(page);
      const drawn = (await readDial(page)).texts.map((t) => `${t.role} ${t.id}`);
      const { fewest, most } = OVERVIEW_CAPABILITY_NAMES[`${viewport.width}x${viewport.height}`]!;
      const capabilities = drawn.filter((n) => n.startsWith("capability "));
      expect.soft(drawn.filter((n) => !n.startsWith("capability ")).sort(), "the resting overview draws the titles and captions it drew").toEqual([...OVERVIEW_TITLES].sort());
      expect.soft(capabilities.length, `the resting overview names as many capabilities as a fresh load does: ${capabilities.join(", ")}`).toBeGreaterThanOrEqual(fewest);
      expect.soft(capabilities.length, `the resting overview names as many capabilities as a fresh load does: ${capabilities.join(", ")}`).toBeLessThanOrEqual(most);
    }
    const starOf = (domainId: string) => {
      const capabilities = clusters.find((c) => c.domainId === domainId)!.capabilityIds;
      return new Set([domainId, ...capabilities, ...[domainId, ...capabilities].flatMap((id) => elementsOf.get(id) ?? [])]);
    };
    const densest = [...clusters].sort((a, b) => starOf(b.domainId).size - starOf(a.domainId).size)[0]!.domainId;
    const domains = [...new Set([densest, "domain:meaning-layer"])];
    for (const domainId of domains) {
      const star = starOf(domainId);
      const watched = [...star];
      const tag = `${viewport.width}x${viewport.height} dock ${dock ? "open" : "closed"} ${domainId}`;
      await openDogfoodFlat(page, viewport, dock);

      await startSampling(page, watched);
      await press(page, domainId);
      await selected(page, domainId);
      expectSmooth(`${tag} domain press`, motionOf(await stopSampling(page), [star], true), true);

      const member = [...(await readDial(page)).discs].filter((d) => clusters.find((c) => c.domainId === domainId)!.capabilityIds.includes(d.id)).sort((a, b) => a.r - b.r)[0]!.id;
      await startSampling(page, watched);
      await press(page, member);
      await selected(page, member);
      expectSmooth(`${tag} member press`, motionOf(await stopSampling(page), [star], false), false);

      if (!dock) {
        await press(page, domainId);
        await selected(page, domainId);
        await settleSelection(page);
        await startSampling(page, watched);
        await page.getByTestId("ontology-map-canvas").focus();
        await page.keyboard.press("Escape");
        await selected(page, null);
        expectSmooth(`${tag} deselect`, motionOf(await stopSampling(page), [star], false), false);
      }

      await openDogfoodFlat(page, viewport, dock);
      const other = clusters.map((c) => c.domainId).find((id) => id !== domainId)!;
      const otherStar = starOf(other);
      await startSampling(page, [...star, ...otherStar]);
      await press(page, domainId);
      // measurement window: the retarget must land while the first star is still opening.
      await page.waitForTimeout(RETARGET_AFTER_MS);
      const retarget = await pressWhileMoving(page, [other, member]);
      await selected(page, retarget);
      expectSmooth(`${tag} retarget to ${retarget}`, motionOf(await stopSampling(page), [star, otherStar], true), false);
    }

    // A reader opens a star to read what is in it: at rest it names at least four in five of its
    // members, and never a member's name past the free map's frame margin. Resting names depend on
    // the zoom steps the camera passed, so which member goes unnamed differs between loads. Every
    // domain is read at the widest window with the dock closed; the narrower or docked windows read
    // the stars their motion opened, since the dock and the width only shrink the free map they share.
    const margin = await page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue("--map-graph-frame-margin-px")));
    const everyDomain = viewport.width === 1410 && !dock;
    for (const { domainId, capabilityIds } of clusters.filter((c) => everyDomain || domains.includes(c.domainId))) {
      await openDogfoodFlat(page, viewport, dock);
      await press(page, domainId);
      await selected(page, domainId);
      await settleSelection(page);
      const dial = await readDial(page);
      const memberNames = dial.texts.filter((t) => t.role === "capability" && capabilityIds.includes(t.id ?? ""));
      const named = capabilityIds.filter((id) => memberNames.some((t) => t.id === id));
      const backed = memberNames.filter((t) => t.backed).length;
      const f = dial.freeRect;
      const outside = memberNames.filter((t) => t.box.minX < f.minX + margin - 0.5 || t.box.maxX > f.maxX - margin + 0.5 || t.box.minY < f.minY + margin - 0.5 || t.box.maxY > f.maxY - margin + 0.5).map((t) => t.id);
      const said = `${viewport.width}x${viewport.height} dock ${dock ? "open" : "closed"} ${domainId}: ${named.length} of ${capabilityIds.length} members named, ${backed} backed, unnamed ${capabilityIds.filter((id) => !named.includes(id)).join(", ") || "none"}, outside the free map ${outside.join(", ") || "none"}`;
      console.log(`[star-names] ${said}`);
      expect.soft(named.length * 5, said).toBeGreaterThanOrEqual(capabilityIds.length * 4);
      expect.soft(outside, said).toEqual([]);
    }
  });
}
