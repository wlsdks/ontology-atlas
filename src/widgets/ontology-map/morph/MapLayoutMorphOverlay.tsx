import { useEffect, useLayoutEffect, useRef } from "react";
import {
  copyCanvasAtCssSize,
  isMapLayoutMorphArmed,
  mapLayoutPublishCount,
  publishMapLayoutSnapshot,
  takeMapLayoutMorph,
  type MapLayoutMark,
  type MapLayoutMarkShape,
  type MapLayoutSnapshot,
} from "@/shared/lib/map-canvas/map-layout-morph-store";
import { cubicBezierAt } from "@/shared/motion/ease";
import { EXIT_TRANSITION, OVERLAY_SPRING_REDUCED } from "@/shared/motion/tokens";
import { massForDegree } from "@/shared/lib/map-canvas/node-spring/mass-spring";
import { readOntologyMapTokens } from "../tokens/read-map-tokens";
import { createGlideFrame, glideVelocity, type GlideFrame } from "./glide";
import { layoutMorphEffect, layoutMorphSize, planLayoutMorph, sampleLayoutMorph, sampleLayoutMorphFrame, type LayoutMorphPlan } from "./layout-morph";

export interface MapLayoutTarget {
  marks: MapLayoutMark[];
  ground: string;
  paint?: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
}

export interface MapLayoutMorphJob {
  /** `cut`: no motion; the outgoing frame stands until the incoming view draws, then goes at once. */
  mode: "ghost" | "fade" | "cut";
  reducedMotion: boolean;
  parentOf: () => ReadonlyMap<string, string>;
  anchorId: string | null;
  degreeOf: () => ReadonlyMap<string, number>;
  /** The outgoing frame holds until the layout it waits for arrives; `signal` stops the wait. */
  target: ((host: HTMLCanvasElement, signal: AbortSignal) => Promise<MapLayoutTarget> | null) | null;
  source: (() => HTMLCanvasElement | null) | null;
}

type Phase = "wait" | "travel" | "hold" | "fade" | "done";

interface MorphRecord {
  mode: "ghost" | "fade" | "cut";
  count: number;
  plannedMs: number;
  travelStartMs: number;
  travelEndMs: number | null;
  fadeStartMs: number | null;
  doneMs: number | null;
  settledBy: string | null;
}

interface MorphRun {
  mode: "ghost" | "fade";
  phase: Phase;
  plan: LayoutMorphPlan | null;
  source: HTMLCanvasElement | null;
  target: HTMLCanvasElement | null;
  ground: string;
  startMs: number | null;
  progress: number;
  elapsedMs: number;
  frame: GlideFrame | null;
  lifted: boolean;
  steppedAtMs: number;
  fadeStartMs: number;
  holdFromMs: number | null;
  /** The outgoing marks while the target is awaited: drawn over a carried backdrop and carried on. */
  waitMarks: readonly MapLayoutMark[] | null;
  waiting: AbortController | null;
  record: MorphRecord;
}

type Carried = { snapshot: MapLayoutSnapshot; velocity: ReadonlyMap<string, { vx: number; vy: number }> };

const GHOST_LIFT = 0.2;
const CROSSFADE_FROM = 0;
const GHOST_HANDOFF_FROM = 0.8;
/** Past the 10 s a layout may take, after which its view says it failed; a view with no concept draws none. */
const HOLD_LIMIT_MS = 12_000;
const RECORD_LIMIT = 8;
const HEX_UNIT = Array.from({ length: 6 }, (_, k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)] as const);

const records: MorphRecord[] = [];
let liveRun: MorphRun | null = null;
let carried: Carried | null = null;

export function installMapLayoutMorphProbe(): void {
  if (typeof window === "undefined" || !new URLSearchParams(window.location.search).has("e2e")) return;
  (window as unknown as { __atlasMapMorph?: unknown }).__atlasMapMorph = {
    records: () => records.map((record) => ({ ...record })),
    live: () =>
      liveRun
        ? { mode: liveRun.mode, phase: liveRun.phase, progress: liveRun.progress, elapsedMs: liveRun.elapsedMs, durationMs: liveRun.plan?.durationMs ?? 0, lifted: liveRun.lifted, startMs: liveRun.startMs, at: liveRun.steppedAtMs }
        : null,
    marks: (atMs?: number) =>
      liveRun?.plan ? sampleLayoutMorph(liveRun.plan, atMs ?? liveRun.elapsedMs).map(({ id, x, y }) => ({ id, x, y })) : [],
    aims: () => (liveRun?.plan ? liveRun.plan.ids.map((id, i) => ({ id, x: liveRun!.plan!.x1[i]!, y: liveRun!.plan!.y1[i]! })) : []),
    delays: () => (liveRun?.plan ? Object.fromEntries(liveRun.plan.ids.map((id, i) => [id, liveRun!.plan!.glide.delayMs[i]!])) : {}),
    velocity: (atMs?: number) => (liveRun?.plan ? Object.fromEntries(glideVelocity(liveRun.plan.glide, liveRun.plan, atMs ?? liveRun.elapsedMs)) : {}),
    publishes: () => mapLayoutPublishCount(),
  };
}

const window01 = (from: number, to: number, p: number) => Math.min(1, Math.max(0, (p - from) / (to - from)));

function traceShape(path: Path2D, shape: MapLayoutMarkShape, x: number, y: number, r: number): void {
  if (!(r > 0)) return;
  if (shape === "disc") {
    path.moveTo(x + r, y);
    path.arc(x, y, r, 0, Math.PI * 2);
  } else if (shape === "square") {
    path.rect(x - r, y - r, 2 * r, 2 * r);
  } else {
    path.moveTo(x + r, y);
    for (const [cx, cy] of HEX_UNIT) path.lineTo(x + r * cx, y + r * cy);
    path.closePath();
  }
}

function colorMixer(ctx: CanvasRenderingContext2D) {
  const parsed = new Map<string, [number, number, number] | null>();
  const rgb = (color: string) => {
    if (parsed.has(color)) return parsed.get(color)!;
    ctx.fillStyle = "#000";
    ctx.fillStyle = color;
    const normal = String(ctx.fillStyle);
    const hex = /^#([0-9a-f]{6})$/i.exec(normal);
    const rgbMatch = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(normal);
    const value: [number, number, number] | null = hex
      ? [parseInt(hex[1]!.slice(0, 2), 16), parseInt(hex[1]!.slice(2, 4), 16), parseInt(hex[1]!.slice(4, 6), 16)]
      : rgbMatch
        ? [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])]
        : null;
    parsed.set(color, value);
    return value;
  };
  return (from: string, to: string, e: number): string => {
    if (from === to) return from;
    const a = rgb(from);
    const b = rgb(to);
    if (!a || !b) return e < 0.5 ? from : to;
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * e)} ${Math.round(a[1] + (b[1] - a[1]) * e)} ${Math.round(a[2] + (b[2] - a[2]) * e)})`;
  };
}

function drawGhosts(ctx: CanvasRenderingContext2D, plan: LayoutMorphPlan, frame: GlideFrame, atMs: number, visibility: number, mix: ReturnType<typeof colorMixer>) {
  ctx.lineWidth = 1;
  for (const group of plan.groups) {
    const e = layoutMorphEffect(atMs - group.delayMs);
    const alpha = (group.alphaFrom + (group.alphaTo - group.alphaFrom) * e) * visibility;
    if (alpha <= 0.01) continue;
    const shape = e < 0.5 ? group.from.shape : group.to.shape;
    const path = new Path2D();
    for (const i of group.members) {
      traceShape(path, shape, frame.x[i]!, frame.y[i]!, layoutMorphSize(plan.s0[i]!, plan.s1[i]!, frame.p[i]!, e));
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = mix(group.from.fill, group.to.fill, e);
    ctx.fill(path);
    ctx.strokeStyle = mix(group.from.stroke, group.to.stroke, e);
    ctx.stroke(path);
  }
}

function drawMarks(ctx: CanvasRenderingContext2D, marks: readonly MapLayoutMark[]) {
  ctx.lineWidth = 1;
  for (const mark of marks) {
    const path = new Path2D();
    traceShape(path, mark.shape, mark.x, mark.y, mark.size);
    ctx.globalAlpha = mark.alpha;
    ctx.fillStyle = mark.fill;
    ctx.fill(path);
    ctx.strokeStyle = mark.stroke;
    ctx.stroke(path);
  }
  ctx.globalAlpha = 1;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, run: MorphRun, width: number, height: number) {
  const p = run.progress;
  const reveal = run.target ? window01(CROSSFADE_FROM, 1, p) : 0;
  ctx.globalAlpha = 1;
  ctx.fillStyle = run.ground;
  ctx.fillRect(0, 0, width, height);
  if (run.source && reveal < 1) {
    ctx.drawImage(run.source, 0, 0, width, height);
  }
  if (run.target && reveal > 0) {
    ctx.globalAlpha = reveal;
    ctx.drawImage(run.target, 0, 0, width, height);
  }
  ctx.globalAlpha = 1;
}

function drawTravel(ctx: CanvasRenderingContext2D, run: MorphRun, width: number, height: number, mix: ReturnType<typeof colorMixer>) {
  const p = run.progress;
  const frame = sampleLayoutMorphFrame(run.plan!, run.elapsedMs, (run.frame ??= createGlideFrame(run.plan!.ids.length)));
  const lift = run.lifted ? 1 : Math.min(1, p / GHOST_LIFT);
  drawBackdrop(ctx, run, width, height);
  const handoff = run.target ? 1 - window01(GHOST_HANDOFF_FROM, 1, p) : 1;
  drawGhosts(ctx, run.plan!, frame, run.elapsedMs, lift * handoff, mix);
  ctx.globalAlpha = 1;
}

function bitmapAt(canvas: HTMLCanvasElement, paint: (ctx: CanvasRenderingContext2D, width: number, height: number) => void) {
  const box = canvas.getBoundingClientRect();
  const bitmap = canvas.ownerDocument.createElement("canvas");
  bitmap.width = Math.max(1, Math.round(box.width));
  bitmap.height = Math.max(1, Math.round(box.height));
  const ctx = bitmap.getContext("2d");
  if (!ctx) return null;
  paint(ctx, bitmap.width, bitmap.height);
  return bitmap;
}

function startTravel(run: MorphRun, canvas: HTMLCanvasElement, job: MapLayoutMorphJob, snapshot: MapLayoutSnapshot, carry: Carried | null, target: MapLayoutTarget, bitmap: HTMLCanvasElement | null): void {
  run.mode = "ghost";
  run.phase = "travel";
  const degrees = job.degreeOf();
  const heavyDegree = readOntologyMapTokens(canvas).massHeavyDegree;
  run.plan = planLayoutMorph(snapshot.marks, target.marks, job.parentOf(), {
    anchorId: job.anchorId,
    massOf: (id) => massForDegree(degrees.get(id) ?? 0, heavyDegree),
    carried: carry?.velocity,
  });
  run.target = bitmap;
  run.progress = 0;
  run.startMs = null;
  run.lifted = carry !== null;
  run.record.mode = "ghost";
  run.record.count = run.plan.ids.length;
  run.record.plannedMs = run.plan.durationMs;
}

function beginRun(canvas: HTMLCanvasElement, job: MapLayoutMorphJob, now: number, onTarget: (target: MapLayoutTarget | null) => void): MorphRun {
  const snapshot = takeMapLayoutMorph();
  const record: MorphRecord = { mode: job.mode, count: 0, plannedMs: 0, travelStartMs: now, travelEndMs: null, fadeStartMs: null, doneMs: null, settledBy: null };
  const run: MorphRun = {
    mode: "fade",
    phase: "hold",
    plan: null,
    source: snapshot?.bitmap ?? copyCanvasAtCssSize(job.source?.() ?? null),
    target: null,
    ground: snapshot?.ground ?? "transparent",
    startMs: now,
    progress: 1,
    elapsedMs: 0,
    frame: null,
    lifted: false,
    fadeStartMs: now,
    steppedAtMs: now,
    holdFromMs: null,
    waitMarks: null,
    waiting: null,
    record,
  };
  const carry = carried && carried.snapshot === snapshot ? carried : null;
  if (job.mode === "ghost" && job.target && snapshot) {
    const waiting = new AbortController();
    const target = job.target(canvas, waiting.signal);
    if (target) {
      run.phase = "wait";
      run.waiting = waiting;
      run.waitMarks = snapshot.marks;
      run.lifted = carry !== null;
      // The travel starts on the first frame after the positions arrive; until then nothing moves.
      target.then(
        (arrived) => {
          if (run.waiting !== waiting) return;
          run.waiting = null;
          startTravel(run, canvas, job, snapshot, carry, arrived, arrived.paint ? bitmapAt(canvas, arrived.paint) : null);
          onTarget(arrived);
        },
        () => {
          if (run.waiting !== waiting) return;
          run.waiting = null;
          onTarget(null);
        },
      );
    }
  }
  carried = null;
  record.mode = job.mode === "cut" ? "cut" : run.mode;
  records.push(record);
  if (records.length > RECORD_LIMIT) records.shift();
  return run;
}

function release(run: MorphRun): void {
  run.waiting?.abort();
  run.waiting = null;
  for (const bitmap of [run.source, run.target]) if (bitmap) bitmap.width = 0;
  run.source = null;
  run.target = null;
}

function snapshotOf(run: MorphRun, canvas: HTMLCanvasElement): void {
  const snapshot: MapLayoutSnapshot = {
    marks: run.plan ? sampleLayoutMorph(run.plan, run.elapsedMs) : (run.waitMarks ?? []),
    bitmap: bitmapAt(canvas, (ctx, width, height) => {
      if (run.plan) drawBackdrop(ctx, run, width, height);
      else if (run.phase === "wait" && run.source) ctx.drawImage(run.source, 0, 0, width, height);
      else ctx.drawImage(canvas, 0, 0, width, height);
    }),
    ground: run.ground,
  };
  carried =
    run.plan && run.phase === "travel"
      ? { snapshot, velocity: glideVelocity(run.plan.glide, run.plan, run.elapsedMs) }
      : run.phase === "wait"
        ? { snapshot, velocity: new Map() }
        : null;
  publishMapLayoutSnapshot(snapshot);
}

export function MapLayoutMorphOverlay({
  job,
  holding,
  arrangeFailed,
  onTravelEnd,
  onDone,
}: {
  job: MapLayoutMorphJob;
  /** The incoming view has drawn nothing yet. */
  holding: boolean;
  /** The incoming view has no layout to draw: the outgoing frame stays until it has one. */
  arrangeFailed: boolean;
  onTravelEnd: () => void;
  onDone: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runRef = useRef<MorphRun | null>(null);
  const rafRef = useRef<number | null>(null);
  const holdingRef = useRef(holding);
  const arrangeFailedRef = useRef(arrangeFailed);
  const callbacksRef = useRef({ onTravelEnd, onDone });
  const stepRef = useRef<() => void>(() => {});
  const arrivalRef = useRef<(target: MapLayoutTarget | null) => void>(() => {});
  useLayoutEffect(() => {
    holdingRef.current = holding;
    arrangeFailedRef.current = arrangeFailed;
    callbacksRef.current = { onTravelEnd, onDone };
  });

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const run = (runRef.current ??= beginRun(canvas, job, performance.now(), (target) => arrivalRef.current(target)));
    liveRun = run;
    const mix = colorMixer(ctx);
    const paint = () => {
      const box = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(box.width * dpr));
      const h = Math.max(1, Math.round(box.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (run.plan) {
        drawTravel(ctx, run, box.width, box.height, mix);
      } else {
        ctx.clearRect(0, 0, box.width, box.height);
        if (run.source) ctx.drawImage(run.source, 0, 0, box.width, box.height);
        // A carried backdrop holds no marks: the concepts stay where the turned travel left them.
        if (run.phase === "wait" && run.lifted && run.waitMarks) drawMarks(ctx, run.waitMarks);
      }
    };
    const finish = (by: string | null, at = performance.now()) => {
      if (run.phase === "done") return;
      run.phase = "done";
      run.record.doneMs = at;
      run.record.settledBy ??= by;
      release(run);
      callbacksRef.current.onDone();
    };
    const endTravel = (by: string | null, at = performance.now()) => {
      run.progress = 1;
      if (run.plan) run.elapsedMs = run.plan.durationMs;
      run.phase = "hold";
      run.record.travelEndMs = at;
      run.record.settledBy ??= by;
      paint();
      callbacksRef.current.onTravelEnd();
    };
    /** No settled target: the outgoing frame holds until the incoming view draws, then fades. */
    const fallBackToFade = (by: string | null) => {
      run.waiting?.abort();
      run.waiting = null;
      run.mode = "fade";
      run.phase = "hold";
      run.record.mode = "fade";
      run.record.settledBy ??= by;
      callbacksRef.current.onTravelEnd();
      rafRef.current ??= requestAnimationFrame(stepRef.current);
    };
    const settle = (by: string) => {
      if (run.phase === "travel") endTravel(by);
      else if (run.phase === "wait") fallBackToFade(by);
      // Under a frame that still stands in for the incoming view there is nothing to show yet.
      else if (run.phase === "fade" || (run.phase === "hold" && !holdingRef.current)) finish(by);
    };
    const fadeMs = (job.reducedMotion ? OVERLAY_SPRING_REDUCED.duration : EXIT_TRANSITION.duration) * 1000;
    const startDpr = window.devicePixelRatio || 1;
    const step = () => {
      rafRef.current = null;
      const now = performance.now();
      run.steppedAtMs = now;
      if ((window.devicePixelRatio || 1) !== startDpr) settle("dpr");
      // The held outgoing frame is drawn once; the arrival of the target asks for the next frame.
      if (run.phase === "done" || run.phase === "wait") return;
      if (run.phase === "travel") {
        if (run.startMs === null) {
          run.startMs = now;
          run.record.travelStartMs = now;
        }
        run.elapsedMs = Math.max(0, now - run.startMs);
        run.progress = Math.min(1, run.elapsedMs / run.plan!.durationMs);
        if (run.progress >= 1) endTravel(null, now);
        else paint();
      }
      if (run.phase === "hold") {
        run.holdFromMs ??= now;
        // The held frame is already drawn; the view's first draw asks for the next one.
        if (holdingRef.current && arrangeFailedRef.current) return;
        if (holdingRef.current && now - run.holdFromMs < HOLD_LIMIT_MS) {
          rafRef.current = requestAnimationFrame(step);
          return;
        }
        if (job.mode === "cut") {
          finish(null, now);
          return;
        }
        run.phase = "fade";
        run.fadeStartMs = now;
        run.record.fadeStartMs = run.fadeStartMs;
      }
      if (run.phase === "fade") {
        const t = Math.min(1, Math.max(0, (now - run.fadeStartMs) / fadeMs));
        canvas.style.opacity = String(1 - (job.reducedMotion ? t : cubicBezierAt(EXIT_TRANSITION.ease, t)));
        if (t >= 1) {
          finish(null, now);
          return;
        }
      }
      rafRef.current = requestAnimationFrame(step);
    };
    stepRef.current = step;
    arrivalRef.current = (target) => {
      if (!target) fallBackToFade(null);
      else rafRef.current ??= requestAnimationFrame(step);
    };
    if (run.phase !== "done") {
      paint();
      if (run.mode === "fade" && run.phase !== "wait") callbacksRef.current.onTravelEnd();
      rafRef.current ??= requestAnimationFrame(step);
    }

    const onInput = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("[data-map-layout-pick]")) return;
      settle(event.type);
    };
    const onResize = () => settle("resize");
    const onHidden = () => {
      if (document.hidden) settle("hidden");
    };
    window.addEventListener("pointerdown", onInput, true);
    window.addEventListener("wheel", onInput, { capture: true, passive: true });
    window.addEventListener("keydown", onInput, true);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      arrivalRef.current = () => {};
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      window.removeEventListener("pointerdown", onInput, true);
      window.removeEventListener("wheel", onInput, true);
      window.removeEventListener("keydown", onInput, true);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onHidden);
      if (isMapLayoutMorphArmed() && (run.phase === "wait" || run.phase === "travel" || run.phase === "hold")) snapshotOf(run, canvas);
      if (liveRun === run) liveRun = null;
    };
  }, [job]);

  useEffect(() => {
    if ((!holding || !arrangeFailed) && runRef.current?.phase === "hold" && rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => stepRef.current());
    }
  }, [holding, arrangeFailed]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
      <canvas ref={canvasRef} data-testid="map-layout-morph" className="block h-full w-full" />
    </div>
  );
}
