import { MOTION, STAGGER } from "@/shared/motion/tokens";
import { SPRING, springVisualMs } from "@/shared/motion/spring";

type Point = { x: number; y: number };
export type MorphRecord = { mode: "ghost" | "fade" | "cut"; count: number; plannedMs: number; travelStartMs: number; travelEndMs: number | null; fadeStartMs: number | null; doneMs: number | null; settledBy: string | null };
/** `MapLayoutMorphOverlay`'s probe: the runs so far, the live one, and where its sampler puts every concept. */
export type MorphProbe = {
  records: () => MorphRecord[];
  live: () => { mode: string; phase: string; progress: number; elapsedMs: number; durationMs: number; lifted: boolean } | null;
  marks: (atMs?: number) => ({ id: string } & Point)[];
  delays: () => Record<string, number>;
  velocity: (atMs?: number) => Record<string, { vx: number; vy: number }>;
  publishes: () => number;
};
/** One drawn frame of a switch: what the overlay painted, and the view under it as it last drew. */
export type SwitchFrame = {
  at: number;
  phase: string | null;
  elapsedMs: number;
  /** `picture` is how much of the outgoing picture still shows, 0 to 1. */
  overlay: { opacity: number; centres: [number, number][]; picture: number } | null;
  marks: ({ id: string } & Point)[];
  under: { view: "flat" | "hex"; pose: string; arrived: boolean; at: Readonly<Record<string, readonly [number, number]>> } | null;
};

const FRAME = 1000 / 60;
/** The shortest and longest travel the camera's spring and the containment stagger allow. */
const TRAVEL_MS = { least: springVisualMs(SPRING.canvas), most: 3 * STAGGER * 1000 + springVisualMs(SPRING.canvas, 2) + 1 };
const NINETY_PERCENT_BY_MS = 540;
/** The share of the whole way one 60 Hz frame may cover: more reads as a jump. */
const SHARE_CEILING = { first: 0.2, any: 0.25 };
const FADE_STEP_CEILING = 0.5;
/** How far a concept may land from where the incoming view draws it, and that view move it after. */
const LANDING_PX = 2;
const COVERED = 0.999;
/** The share of the travel by which the outgoing map is gone: later, the board forms over a second map. */
const OUTGOING_GONE_BY = 0.5;

const apart = (a: Point, [x, y]: readonly [number, number]) => Math.hypot(a.x - x, a.y - y);
const name = (frame: SwitchFrame, from: number) => `${Math.round(frame.at - from)} ms (${frame.phase ?? "no overlay"})`;

/** The frames that showed no view that has drawn, and neither the outgoing picture nor the travelling concepts on the overlay. */
export function bareFrames(frames: readonly SwitchFrame[]): string[] {
  return frames.filter(({ overlay, under }) => under === null && !(overlay && overlay.opacity >= COVERED && (overlay.picture >= COVERED || overlay.centres.length > 0))).map((f) => name(f, frames[0]!.at));
}

/** The frames that took away more than half the picture at once, a stall counted as the one frame it shows. */
export function fadeJumps(frames: readonly SwitchFrame[]): string[] {
  return frames.slice(1).flatMap((f, i) => {
    const was = frames[i]!.overlay?.opacity ?? 0;
    const now = f.overlay?.opacity ?? 0;
    return was - now > FADE_STEP_CEILING ? [`${was.toFixed(2)} to ${now.toFixed(2)} at ${name(f, frames[0]!.at)}`] : [];
  });
}

/** What is wrong with a picked switch that carries the concepts across, or nothing. `ends` are the marks at the travel's end. */
export function carriedSwitchFaults(frames: readonly SwitchFrame[], run: MorphRecord, starts: readonly ({ id: string } & Point)[], ends: readonly ({ id: string } & Point)[]): string[] {
  const faults: string[] = [];
  if (run.mode !== "ghost" || run.count === 0 || run.travelEndMs === null) return [`carried ${run.count} concepts as a ${run.mode}`];
  if (run.plannedMs < TRAVEL_MS.least || run.plannedMs > TRAVEL_MS.most) faults.push(`planned ${run.plannedMs} ms`);
  const travelled = run.travelEndMs - run.travelStartMs;
  if (travelled < run.plannedMs || travelled > run.plannedMs + FRAME + 0.01) faults.push(`travelled ${travelled} ms of a planned ${run.plannedMs} ms`);

  const endOf = new Map(ends.map((m) => [m.id, [m.x, m.y] as const]));
  const left = (marks: readonly ({ id: string } & Point)[]) => marks.reduce((sum, m) => sum + (endOf.has(m.id) ? apart(m, endOf.get(m.id)!) : 0), 0);
  const way = left(starts);
  const travel = frames.filter((f) => f.phase === "travel" && f.elapsedMs > 0);
  let before = { elapsedMs: 0, left: 1 };
  let ninety: number | null = null;
  travel.forEach((f, i) => {
    const now = { elapsedMs: f.elapsedMs, left: left(f.marks) / way };
    const share = ((before.left - now.left) * FRAME) / (now.elapsedMs - before.elapsedMs);
    if (i === 0 && share <= 0) faults.push("the first travel frame moved nothing");
    if (share > (i === 0 ? SHARE_CEILING.first : SHARE_CEILING.any)) faults.push(`covered ${(100 * share).toFixed(0)} % of the way in the frame at ${f.elapsedMs.toFixed(0)} ms`);
    if (ninety === null && now.left <= 0.1) ninety = f.elapsedMs;
    before = now;
    const strays = f.overlay!.centres.filter(([x, y]) => !f.marks.some((m) => apart(m, [x, y]) < 0.5));
    if (f.overlay!.centres.length === 0) faults.push(`painted no concept at ${f.elapsedMs.toFixed(0)} ms`);
    if (f.elapsedMs > OUTGOING_GONE_BY * run.plannedMs && f.overlay!.picture > 0) faults.push(`still showed the outgoing map at ${f.elapsedMs.toFixed(0)} ms`);
    if (strays.length > 0) faults.push(`painted ${strays.length} shapes off their concepts at ${f.elapsedMs.toFixed(0)} ms`);
  });
  if (ninety === null || ninety > NINETY_PERCENT_BY_MS) faults.push(`reached ninety percent at ${ninety} ms`);

  const shown = frames.filter((f) => f.under !== null || f.phase === null);
  const rest = frames.at(-1)!.under!;
  if (shown.some((f) => f.under?.pose !== rest.pose)) faults.push("the incoming view's camera moved after the handoff");
  if (shown.some((f) => !f.under?.arrived)) faults.push("the incoming view replayed its own arrival");
  const moved = shown.flatMap((f) => Object.entries(f.under?.at ?? {}).filter(([id, at]) => rest.at[id] && apart({ x: at[0], y: at[1] }, rest.at[id]) > LANDING_PX).map(([id]) => id));
  if (moved.length > 0) faults.push(`the incoming view moved ${[...new Set(moved)].join(", ")} after the handoff`);
  const landed = ends.filter((m) => rest.at[m.id]);
  if (landed.length === 0) faults.push("no carried concept is drawn in the incoming view");
  const missed = landed.filter((m) => apart(m, rest.at[m.id]!) > LANDING_PX);
  if (missed.length > 0) faults.push(`${missed.length} of ${landed.length} concepts landed off their place, ${missed[0]!.id} by ${apart(missed[0]!, rest.at[missed[0]!.id]!).toFixed(1)} px`);
  return [...faults, ...bareFrames(frames).map((f) => `nothing on screen at ${f}`), ...fadeJumps(frames).map((f) => `the fade jumped from ${f}`)];
}

export const FAST_FADE_MS = MOTION.fast.duration * 1000;
