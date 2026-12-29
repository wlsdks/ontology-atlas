import type { DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";

/**
 * Whether a star of the Flat map opened, retargeted or closed well, read from the marks and names of
 * every drawn frame. Pure: `star-motion.test.tsx` judges simulated frames with it and
 * `map-flat-graph-star-motion.spec.ts` the frames a browser painted.
 */

/** The fastest any mark of an opening star may change its radius, in px per ms (2 px per 60 Hz frame). */
const RADIUS_PX_PER_MS = 0.12;
/** The largest zoom step per 60 Hz frame, as a share of the zoom. */
const ZOOM_STEP_PER_FRAME = 0.08;
/** The largest radius step any mark takes in one drawn frame that came in time, in px. */
const RADIUS_STEP_PX = 3.4;
/** The largest change of a name's drawn ink per 60 Hz frame. */
const NAME_INK_STEP_PER_FRAME = 0.2;
/**
 * The largest change of a disc's pace across the canvas in one 60 Hz frame's time, in px per 60 Hz
 * frame: a disc that jumps and carries on changes its pace by the jump. The change is divided by the
 * time between the two paces, as a frame of 50 ms holds the speeding up of the three it stands for.
 * The map's own motion reaches 4.3 at 60 Hz, 10.8 where frames last 8, 17 and 33 ms, and 8.7 in a
 * browser on a busy computer. Inside a 50 ms frame a jump shows only past about 50 to 100 px, so the
 * stopped clock of `star-motion.test.tsx`, whose frames are even, is what holds every jump to 15.
 */
const PACE_STEP_PX = 15;
/**
 * A painted frame that lasted longer than this many 60 Hz frames (50 ms) came late. That is a matter
 * of smoothness and not of a jump, so no pace is read over it, nor a radius step: the camera has gone
 * on by the clock, and marks that kept their size would lie over each other. Px per ms still holds.
 */
const LATE_FRAMES = 3;
const FRAME_MS = 1000 / 60;
/** The press shows on the map by this animation frame after it. */
const FIRST_FRAME = 3;
const OVERLAP_PX = 0.5;

/** A mark: id, centre, radius, and whether it is an element dot grown past its resting radius (a disc reads false). */
type SampledMark = [string, number, number, number, boolean, boolean];
/** A name: id, role, glyph box, ink, whether it draws on a backing, and the side of its mark it stands on. */
type SampledName = [string, string, number, number, number, number, number, boolean, number];
/** `t` is the sampler's frame, `drawn` the frame time of the map frame it read; steps are timed by `drawn`. */
export type Sample = { t: number; drawn: number; zoom: number; w: number; h: number; marks: SampledMark[]; names: SampledName[] };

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

export interface Motion {
  radiusPxPerMs: number;
  worst: string;
  radiusStepPx: number;
  /** The largest change of a disc's pace across the canvas from one painted frame to the next, in px per 60 Hz frame. */
  paceStep: number;
  worstPace: string;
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

/** What one drawn frame's probe gives the judge, the marks and names of `keep` alone. */
export type DrawnFrame = Pick<DialProbe, "drawnAt" | "zoomRatio"> & {
  discs: readonly { id: string | null; x: number; y: number; r: number }[];
  glyphs: readonly { id: string | null; x: number; y: number; r: number; grown: boolean }[];
  texts: readonly DrawnName[];
  fadingTexts: readonly DrawnName[];
};
type DrawnName = Pick<DialProbe["texts"][number], "id" | "role" | "box" | "alpha" | "backed" | "side">;

/** One sample of the judge, from the frame the map last drew when the sampler woke at `t` on a canvas of `size`. O(marks + names). */
export function sampleOf(t: number, d: DrawnFrame, size: { width: number; height: number }, keep: ReadonlySet<string>): Sample {
  return {
    t, drawn: d.drawnAt, zoom: d.zoomRatio, w: size.width, h: size.height,
    marks: [
      ...d.discs.filter((m) => m.id !== null && keep.has(m.id)).map((m): SampledMark => [m.id!, m.x, m.y, m.r, false, true]),
      ...d.glyphs.filter((m) => m.id !== null && keep.has(m.id)).map((m): SampledMark => [m.id!, m.x, m.y, m.r, m.grown, false]),
    ],
    // A name no longer admitted is still painted while its ink runs out, so it is read like any other.
    names: [...d.texts, ...d.fadingTexts].filter((n) => n.id !== null && keep.has(n.id)).map((n): SampledName => [n.id!, n.role, n.box.minX, n.box.maxX, n.box.minY, n.box.maxY, n.alpha, n.backed, n.side]),
  };
}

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

/**
 * Every frame-to-frame figure the limits read, normalised by the measured frame time. A backed name
 * (one held in place with no side clear of the marks) draws on the canvas ground, so it is checked
 * against other names, not against marks.
 */
export function motionOf({ samples, pressAt }: { samples: readonly Sample[]; pressAt: number }, groups: readonly ReadonlySet<string>[], fromOverview: boolean): Motion {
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
      if (Math.round(dt / FRAME_MS) <= LATE_FRAMES) radiusStepPx = Math.max(radiusStepPx, Math.abs(r - prior));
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
  // A disc's pace, in px per 60 Hz frame, against its pace the painted frame before, by the time from the middle of that
  // frame to the middle of this one. A dot may fade out in one place and in at its fan's, so dots are not asked.
  let paceStep = 0;
  let worstPace = "";
  let pace = new Map<string, readonly [number, number]>();
  let priorFrames = 1;
  for (let f = 1; f < painted.length; f += 1) {
    const now = painted[f]!;
    const was = new Map(painted[f - 1]!.marks.map((m) => [m[0], m]));
    const frames = Math.max(1, (now.drawn - painted[f - 1]!.drawn) / FRAME_MS);
    if (Math.round(frames) > LATE_FRAMES) {
      pace = new Map();
      continue;
    }
    const next = new Map<string, readonly [number, number]>();
    for (const [id, x, y, , , disc] of now.marks) {
      if (!disc || x < 0 || y < 0 || x > now.w || y > now.h) continue;
      const before = was.get(id);
      if (before === undefined) continue;
      const [vx, vy] = [(x - before[1]) / frames, (y - before[2]) / frames];
      next.set(id, [vx, vy]);
      const prior = pace.get(id);
      const step = prior === undefined ? 0 : Math.hypot(vx - prior[0], vy - prior[1]) / ((priorFrames + frames) / 2);
      if (step > paceStep) {
        paceStep = step;
        worstPace = `${id} at ${Math.round(now.t - pressAt)} ms`;
      }
    }
    pace = next;
    priorFrames = frames;
  }
  const gaps = samples.slice(1).map((s, i) => [s.t, s.t - samples[i]!.t] as const);
  const afterPress = gaps.filter(([t]) => t > pressAt).slice(0, 3).map(([, gap]) => gap);
  const sorted = gaps.map(([, gap]) => gap).sort((a, b) => a - b);
  const rest = samples.at(-1)?.names.filter(([id]) => groups.some((g) => g.has(id))) ?? [];
  return {
    paceStep, worstPace,
    pressFrameMs: Math.max(0, ...afterPress), medianFrameMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
    restNames: rest.length, backedNames: rest.filter(([, , , , , , , backed]) => backed).length,
    radiusPxPerMs, worst, radiusStepPx, inkStep, worstInk, zoomStep, overlapFrames, overlapPairs: [...overlapPairs].slice(0, 6), nameFrames, namePairs: [...namePairs].slice(0, 6), dotFrames, dotPairs: [...dotPairs].slice(0, 6), standing: standingSeen,
    firstFrameMs: firstChange - pressAt, firstFrame: samples.filter((s) => s.t > pressAt && s.t <= firstChange).length, totalMs: lastChange - pressAt, zoomReversals, radiusReversals: [...radiusReversals].slice(0, 6),
    blinks: [...blinks].slice(0, 6), plateDrops: [...plateDrops].slice(0, 6),
  };
}

export function describeMotion(name: string, m: Motion): string {
  return `[star-motion] ${name}: radius ${m.radiusPxPerMs.toFixed(3)} px/ms (${m.worst}), radius step ${m.radiusStepPx.toFixed(2)} px, pace step ${m.paceStep.toFixed(1)} px (${m.worstPace}), name ink step ${m.inkStep.toFixed(3)} (${m.worstInk}), zoom step ${(m.zoomStep * 100).toFixed(1)} % per frame, `
    + `${m.overlapFrames} frames with overlaps ${m.overlapPairs.join(", ")}, ${m.nameFrames} frames with names on names or discs ${m.namePairs.join(", ")}, ${m.dotFrames} frames with unbacked names on grown dots ${m.dotPairs.join(", ")}, crossings standing before the press ${m.standing.join(", ") || "none"}, first frame ${m.firstFrameMs.toFixed(0)} ms (frame ${m.firstFrame}; press frames up to ${m.pressFrameMs.toFixed(1)} ms against a median ${m.medianFrameMs.toFixed(1)} ms), total ${m.totalMs.toFixed(0)} ms, `
    + `zoom reversals ${m.zoomReversals}, radius reversals ${m.radiusReversals.join(", ") || "none"}, names at rest ${m.restNames} (${m.backedNames} backed), `
    + `discs gone for a frame ${m.blinks.join(", ") || "none"}, plates dropped over grown dots ${m.plateDrops.join(", ") || "none"}`;
}

/**
 * Each rule of a star's motion that `m` breaks, with its figures. An `opening` also keeps names and
 * never turns back; a `retarget` sends the moving camera elsewhere, so a disc's pace may turn with it.
 */
export function starMotionFaults(m: Motion, kind: "opening" | "retarget" | "handover"): string[] {
  const faults: string[] = [];
  const rule = (holds: boolean, said: string) => { if (!holds) faults.push(said); };
  rule(m.radiusPxPerMs <= RADIUS_PX_PER_MS, `a radius changes at ${m.radiusPxPerMs.toFixed(3)} px/ms, past ${RADIUS_PX_PER_MS}: ${m.worst}`);
  rule(m.radiusStepPx <= RADIUS_STEP_PX, `a radius steps ${m.radiusStepPx.toFixed(2)} px in one frame, past ${RADIUS_STEP_PX}`);
  rule(kind === "retarget" || m.paceStep <= PACE_STEP_PX, `a disc jumps: its pace changes ${m.paceStep.toFixed(1)} px in a 60 Hz frame's time, past ${PACE_STEP_PX}: ${m.worstPace}`);
  rule(m.inkStep < NAME_INK_STEP_PER_FRAME, `a name's ink changes ${m.inkStep.toFixed(3)} in a frame: ${m.worstInk}`);
  rule(m.zoomStep <= ZOOM_STEP_PER_FRAME, `the zoom steps ${(m.zoomStep * 100).toFixed(1)} % in a frame`);
  rule(m.overlapFrames === 0, `${m.overlapFrames} frames draw two marks of the star over each other: ${m.overlapPairs.join(", ")}`);
  rule(m.nameFrames === 0, `${m.nameFrames} frames draw a name whose ink rises or holds over another name or a disc not its own: ${m.namePairs.join(", ")}`);
  rule(m.dotFrames === 0, `${m.dotFrames} frames draw a name whose ink rises or holds off its backing over a grown dot: ${m.dotPairs.join(", ")}`);
  rule(m.firstFrame <= FIRST_FRAME, `the press shows on frame ${m.firstFrame}, past ${FIRST_FRAME}`);
  rule(m.blinks.length === 0, `a disc of the star leaves for a frame and comes back: ${m.blinks.join(", ")}`);
  rule(m.plateDrops.length === 0, `a name drops its plate while a grown dot crosses it: ${m.plateDrops.join(", ")}`);
  if (kind === "opening") {
    rule(m.restNames > 0, "the opened star keeps no name at rest");
    rule(m.zoomReversals === 0, `the zoom turns back ${m.zoomReversals} times while the star opens`);
    rule(m.radiusReversals.length === 0, `a radius turns back while the star opens: ${m.radiusReversals.join(", ")}`);
  }
  return faults;
}

/**
 * What an opened star at rest leaves unread: it names at least four in five of its members, and no
 * member's name past the free map's frame margin. Which member goes unnamed depends on the zoom
 * steps the camera passed.
 */
export function restingNameFaults(dial: Pick<DialProbe, "texts" | "freeRect">, capabilityIds: readonly string[], frameMarginPx: number): string[] {
  const memberNames = dial.texts.filter((t) => t.role === "capability" && t.id !== null && capabilityIds.includes(t.id));
  const unnamed = capabilityIds.filter((id) => !memberNames.some((t) => t.id === id));
  const f = dial.freeRect;
  const m = frameMarginPx - 0.5;
  const outside = memberNames.filter((t) => t.box.minX < f.minX + m || t.box.maxX > f.maxX - m || t.box.minY < f.minY + m || t.box.maxY > f.maxY - m).map((t) => t.id);
  return [
    ...(unnamed.length * 5 > capabilityIds.length ? [`${unnamed.length} of ${capabilityIds.length} members go unnamed: ${unnamed.join(", ")}`] : []),
    ...(outside.length > 0 ? [`names past the free map: ${outside.join(", ")}`] : []),
  ];
}
