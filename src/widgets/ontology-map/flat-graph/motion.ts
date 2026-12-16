import { cubicBezierAt } from "@/shared/motion/ease";
import { EXIT_TRANSITION, MOTION, MOTION_EASE } from "@/shared/motion/tokens";
import type { Point } from "../dial/dial-shapes";
import { neuralSpreadHopMs } from "../model/dome-view/neural/neural-impact";
import type { GraphAttention, GraphLine } from "./attention";

/** A pointer resting on a concept for less than this lights nothing, so a sweep across the map never strobes. */
export const FLAT_HOVER_INTENT_MS = 80;

/**
 * The Flat graph's attention timing. A lit set arrives as a wave: the focus first, the farthest lit
 * concept `waveMs` later, each concept rising over `riseMs` and each line drawing from its source end
 * over `drawMs`. A selection's impact follows hop by hop, `impactHopMs` apart, every hop shortened
 * equally when the whole spread would outlast `impactSpreadMs`. Leaving runs on the exit clock and
 * curve, faster than arriving.
 */
export const FLAT_MOTION = {
  hoverIntentMs: FLAT_HOVER_INTENT_MS,
  waveMs: MOTION.fast.duration * 1000,
  riseMs: MOTION.fast.duration * 1000,
  drawMs: MOTION.base.duration * 1000,
  impactHopMs: MOTION.base.duration * 1000,
  impactSpreadMs: MOTION.choreography.duration * 1000,
  exitMs: EXIT_TRANSITION.duration * 1000,
} as const;

/** The step ink that starts to arrive takes in its first frame: one 60 Hz frame. */
export const ARRIVAL_STEP_MS = 1000 / 60;

/** Ink at `from`, `stepMs` nearer `target`: full ink per `riseMs` arriving and per `exitMs` leaving. O(1). */
export function inkToward(from: number, target: number, stepMs: number): number {
  return target > from ? Math.min(target, from + stepMs / FLAT_MOTION.riseMs) : Math.max(target, from - stepMs / FLAT_MOTION.exitMs);
}

/** The speed `dampedStep` left its value with, read right after the call so a frame of marks allocates nothing. */
export const DAMPED = { perMs: 0 };

/**
 * One step of a critically damped approach: a value at `from` moving at `perMs` goes toward `target`
 * over `stepMs`, gathers and sheds speed over about `settleMs`, never exceeds `maxPerMs` and never
 * passes the target. Returns the new value and leaves its speed in `DAMPED.perMs`. O(1).
 */
export function dampedStep(from: number, perMs: number, target: number, stepMs: number, settleMs: number, maxPerMs: number): number {
  const omega = 2 / settleMs;
  const x = omega * stepMs;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const lead = maxPerMs * settleMs;
  const gap = Math.min(lead, Math.max(-lead, from - target));
  const carry = (perMs + omega * gap) * stepMs;
  const reach = maxPerMs * stepMs;
  let next = Math.min(from + reach, Math.max(from - reach, from - gap + (gap + carry) * decay));
  let nextPerMs = Math.min(maxPerMs, Math.max(-maxPerMs, (perMs - omega * carry) * decay));
  if (target > from === next > target) {
    next = target;
    nextPerMs = 0;
  }
  DAMPED.perMs = nextPerMs;
  return next;
}

const EASE_SAMPLES = 128;

function sampledCurve(curve: readonly [number, number, number, number]): Float64Array {
  const table = new Float64Array(EASE_SAMPLES + 1);
  for (let i = 0; i <= EASE_SAMPLES; i += 1) table[i] = cubicBezierAt(curve, i / EASE_SAMPLES);
  return table;
}

/** The ramp's curves as tables, so a frame eases hundreds of concepts without solving a bezier each. */
const ENTRY_CURVE = sampledCurve(MOTION_EASE);
const EXIT_CURVE = sampledCurve(EXIT_TRANSITION.ease);

function eased(table: Float64Array, t: number): number {
  if (!(t > 0)) return 0;
  if (t >= 1) return 1;
  const at = t * EASE_SAMPLES;
  const i = at | 0;
  return table[i]! + (table[i + 1]! - table[i]!) * (at - i);
}

/**
 * Wave delays of one lit set: 0 at the focus, `waveMs` at the lit concept farthest from it, the rest
 * by distance. A lifted dependant at distance d starts d − 1 impact hops after the wave, so the
 * impact arrives hop by hop. O(lit + lifted).
 */
export function waveDelays(attention: GraphAttention, positionOf: (id: string) => Point | undefined, waveMs: number): Map<string, number> {
  const delays = new Map<string, number>();
  const lit = attention.lit;
  const focus = attention.focusId === null ? undefined : positionOf(attention.focusId);
  if (lit === null || focus === undefined) return delays;
  let far = 0;
  for (const id of lit) {
    const at = positionOf(id);
    if (at) far = Math.max(far, Math.hypot(at.x - focus.x, at.y - focus.y));
  }
  for (const id of lit) {
    const at = positionOf(id);
    delays.set(id, at && far > 0 ? (Math.hypot(at.x - focus.x, at.y - focus.y) / far) * waveMs : 0);
  }
  if (attention.lifted.size === 0) return delays;
  let hops = 0;
  for (const lifted of attention.lifted.values()) hops = Math.max(hops, lifted.distance - 1);
  const hopMs = neuralSpreadHopMs(hops, FLAT_MOTION.impactHopMs, FLAT_MOTION.impactSpreadMs);
  for (const [id, lifted] of attention.lifted) delays.set(id, waveMs + (lifted.distance - 1) * hopMs);
  return delays;
}

/** One relation line as a frame draws it: `reach` of the way from its source end. */
export interface DrawnLine {
  line: GraphLine;
  reach: number;
  /** True for the current focus's lines, false for an earlier focus's lines retracting. */
  current: boolean;
}

interface HeldLine { line: GraphLine; reach: number }

/** Scalars that read the whole picture rather than one concept. */
export const MOTION_SHARE = { focus: 0, project: 1 } as const;
type ShareSlot = (typeof MOTION_SHARE)[keyof typeof MOTION_SHARE];

const NO_DELAYS: ReadonlyMap<string, number> = new Map();

/**
 * A line leaves at this share of its far concept's wave delay, so it lands as that concept lights
 * and overlaps a retracting predecessor instead of waiting for it.
 */
const LINE_LEAD = 0.5;

/**
 * The attention clock of one map. Each change snapshots the picture on screen, concept by concept
 * and line by line, and moves from there to the new attention: a retarget never passes through the
 * rest picture, and a pointer that leaves before `hoverIntentMs` has started nothing. Every motion
 * ends at `endAt`; from then `settled` holds and the frame loop may idle.
 *
 * A concept's state is two weights, lit and sunk; what remains of 1 is the rest picture.
 */
export class GraphMotion {
  current: GraphAttention;
  /** The attention this change left; a selected disc in it shrinks back on the base clock. */
  previous: GraphAttention;
  changedAt = Number.NEGATIVE_INFINITY;
  startAt = Number.NEGATIVE_INFINITY;
  endAt = Number.NEGATIVE_INFINITY;
  /** Every motion of the current attention has ended: the picture is `current` exactly. */
  settled = true;
  progress = 1;
  /** The whole-picture clock: shares, the selected disc's growth and its ring follow it. */
  baseMix = 1;
  /** The lines to draw this frame, `drawnCount` of them; entries are reused across frames. */
  readonly drawn: DrawnLine[] = [];
  drawnCount = 0;

  private now = 0;
  private exiting = false;
  private delays: ReadonlyMap<string, number> = NO_DELAYS;
  private readonly index = new Map<string, number>();
  private fromLit = new Float64Array(256);
  private fromSink = new Float64Array(256);
  private fromTint = new Float64Array(256);
  /** Per concept, the longest drawn line leaving it this frame: its source stays at least this lit. */
  private hold = new Float64Array(256);
  private readonly anchored: number[] = [];
  private fromLines = new Map<string, HeldLine>();
  private readonly currentKeys = new Set<string>();
  private readonly fromShares = new Float64Array(2);
  private readonly lastShares = new Float64Array(2);
  private readonly out = new Float64Array(2);

  constructor(initial: GraphAttention) {
    this.current = initial;
    this.previous = initial;
    for (const line of initial.lines) this.currentKeys.add(line.key);
  }

  /**
   * Moves the clock to `now` under `attention`. `delaysOf` gives a lit attention's wave delays; the
   * caller caches it. A change costs O(concepts seen); a frame costs O(lines) here.
   */
  advance(attention: GraphAttention, now: number, reducedMotion: boolean, delaysOf: (a: GraphAttention) => ReadonlyMap<string, number>): void {
    if (attention.key !== this.current.key) this.change(attention, now, reducedMotion, delaysOf);
    else if (reducedMotion) this.endAt = Math.min(this.endAt, now);
    this.at(now);
    this.planLines();
  }

  /** True while the frame loop must keep drawing: a wait, a wave, a draw or a retract is running. */
  get active(): boolean {
    return !this.settled;
  }

  /** Registers a concept the frame draws, so the next change can start from its ink. O(1). */
  see(id: string): void {
    if (this.index.has(id)) return;
    const i = this.slotOf(id);
    this.fromLit[i] = 0;
    this.fromSink[i] = 0;
    this.fromTint[i] = 0;
  }

  /** A concept's ink now: `rest` at rest, 1 when lit, `sink` when sunk. */
  ink(id: string, sink: number, rest: number): number {
    const w = this.weights(id);
    return rest * (1 - w[0]! - w[1]!) + w[0]! + sink * w[1]!;
  }

  litShare(id: string): number {
    return this.weights(id)[0]!;
  }

  /**
   * How far a concept has moved toward the project's ink, 0 to 1. The tint rides the base clock, so
   * it waits out `hoverIntentMs` with the rest of the picture and fades back on a leave.
   */
  tintShare(id: string): number {
    const target = this.current.tinted.has(id) ? 1 : 0;
    if (this.settled) return target;
    const i = this.index.get(id);
    const from = i === undefined ? (this.previous.tinted.has(id) ? 1 : 0) : this.fromTint[i]!;
    return from + (target - from) * this.baseMix;
  }

  /** A whole-picture scalar moving from what it showed at the change to `target` on the base clock. */
  share(slot: ShareSlot, target: number): number {
    const value = this.settled ? target : this.fromShares[slot]! + (target - this.fromShares[slot]!) * this.baseMix;
    this.lastShares[slot] = value;
    return value;
  }

  private at(now: number): void {
    this.now = now;
    this.settled = now >= this.endAt;
    const span = Math.max(1, this.endAt - this.changedAt);
    this.progress = this.settled ? 1 : Math.min(1, Math.max(0, (now - this.changedAt) / span));
    const elapsed = now - this.startAt;
    this.baseMix = this.settled ? 1 : eased(this.exiting ? EXIT_CURVE : ENTRY_CURVE, elapsed / (this.exiting ? FLAT_MOTION.exitMs : FLAT_MOTION.riseMs));
  }

  private weights(id: string): Float64Array {
    const out = this.out;
    const target = this.current.lit;
    const lit = target !== null && target.has(id);
    const lifted = target === null || lit || this.current.lifted.size === 0 ? undefined : this.current.lifted.get(id);
    const lift = lifted === undefined ? 0 : lifted.strength;
    const targetLit = lit ? 1 : lift;
    const targetSink = target !== null && !lit ? 1 - lift : 0;
    if (this.settled) {
      out[0] = targetLit;
      out[1] = targetSink;
      return out;
    }
    const i = this.index.get(id);
    const fromLit = i === undefined ? 0 : this.fromLit[i]!;
    const fromSink = i === undefined ? 0 : this.fromSink[i]!;
    const p = this.conceptProgress(id, lit || lifted !== undefined);
    if (lifted !== undefined && !this.exiting) {
      // A lifted dependant sinks with the rest at once, then lifts as its hop arrives.
      const sunk = this.conceptProgress(id, false);
      out[0] = fromLit * (1 - sunk) * (1 - p) + targetLit * p;
      out[1] = (fromSink + (1 - fromSink) * sunk) * (1 - p) + targetSink * p;
    } else {
      out[0] = fromLit + (targetLit - fromLit) * p;
      out[1] = fromSink + (targetSink - fromSink) * p;
    }
    const held = i === undefined ? 0 : this.hold[i]!;
    if (held > out[0]) {
      out[0] = held;
      out[1] = Math.min(out[1], 1 - held);
    }
    return out;
  }

  private conceptProgress(id: string, waved: boolean): number {
    const elapsed = this.now - this.startAt;
    if (elapsed < 0) return 0;
    if (this.exiting) return eased(EXIT_CURVE, elapsed / FLAT_MOTION.exitMs);
    const delay = waved ? this.delays.get(id) ?? 0 : 0;
    return eased(ENTRY_CURVE, (elapsed - delay) / FLAT_MOTION.riseMs);
  }

  private lineReach(line: GraphLine, from: number, current: boolean): number {
    if (this.settled) return current ? 1 : 0;
    const elapsed = this.now - this.startAt;
    if (elapsed < 0) return from;
    if (!current) return from * (1 - eased(EXIT_CURVE, elapsed / FLAT_MOTION.exitMs));
    if (from >= 1) return 1;
    const far = line.from === this.current.focusId ? line.to : line.from;
    const delay = Math.max(this.delays.get(line.from) ?? 0, (this.delays.get(far) ?? 0) * LINE_LEAD);
    return from + (1 - from) * eased(ENTRY_CURVE, (elapsed - delay) / FLAT_MOTION.drawMs);
  }

  private planLines(): void {
    for (let i = 0; i < this.anchored.length; i += 1) this.hold[this.anchored[i]!] = 0;
    this.anchored.length = 0;
    let n = 0;
    const lines = this.current.lines;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      const from = this.settled ? 1 : this.fromLines.get(line.key)?.reach ?? 0;
      n = this.putLine(n, line, this.lineReach(line, from, true), true);
    }
    if (!this.settled) {
      for (const held of this.fromLines.values()) {
        if (this.currentKeys.has(held.line.key)) continue;
        n = this.putLine(n, held.line, this.lineReach(held.line, held.reach, false), false);
      }
    }
    this.drawnCount = n;
  }

  private putLine(n: number, line: GraphLine, reach: number, current: boolean): number {
    if (!(reach > 0)) return n;
    const slot = (this.drawn[n] ??= { line, reach: 0, current: true });
    slot.line = line;
    if (slot.reach !== reach) slot.reach = reach;
    slot.current = current;
    const source = this.slotOf(line.from);
    if (this.hold[source] === 0) this.anchored.push(source);
    // An impact line holds its dependant no brighter than the strength it lifts to.
    const held = line.lift === undefined ? reach : Math.min(reach, line.lift);
    if (held > this.hold[source]!) this.hold[source] = held;
    return n + 1;
  }

  private slotOf(id: string): number {
    let i = this.index.get(id);
    if (i !== undefined) return i;
    i = this.index.size;
    this.index.set(id, i);
    if (i >= this.fromLit.length) {
      const lit = new Float64Array(this.fromLit.length * 2);
      const sink = new Float64Array(this.fromSink.length * 2);
      const hold = new Float64Array(this.hold.length * 2);
      const tint = new Float64Array(this.fromTint.length * 2);
      lit.set(this.fromLit);
      sink.set(this.fromSink);
      hold.set(this.hold);
      tint.set(this.fromTint);
      this.fromLit = lit;
      this.fromSink = sink;
      this.hold = hold;
      this.fromTint = tint;
    }
    return i;
  }

  /**
   * The same selection's lit set gains or changes its impact while that set is still arriving: the
   * impact joins the running wave instead of starting the picture again. O(1).
   */
  private widens(attention: GraphAttention, now: number): boolean {
    const current = this.current;
    return now < this.endAt && current.lit !== null && attention.lit === current.lit && attention.selected && current.selected && attention.focusId === current.focusId;
  }

  /** Swaps in the wider attention on the running clock: the change's start and its snapshot stand. O(lines). */
  private widen(attention: GraphAttention, reducedMotion: boolean, delaysOf: (a: GraphAttention) => ReadonlyMap<string, number>): void {
    this.current = attention;
    this.currentKeys.clear();
    for (const line of attention.lines) this.currentKeys.add(line.key);
    this.delays = delaysOf(attention);
    let wave = 0;
    for (const delay of this.delays.values()) wave = Math.max(wave, delay);
    const entry = Math.max(FLAT_MOTION.exitMs, wave + Math.max(FLAT_MOTION.riseMs, FLAT_MOTION.drawMs));
    this.endAt = reducedMotion ? this.changedAt : Math.max(this.endAt, this.startAt + entry);
  }

  private change(attention: GraphAttention, now: number, reducedMotion: boolean, delaysOf: (a: GraphAttention) => ReadonlyMap<string, number>): void {
    if (this.widens(attention, now)) {
      this.widen(attention, reducedMotion, delaysOf);
      return;
    }
    this.at(now);
    const seen = this.current.lit;
    if (seen !== null) for (const id of seen) this.slotOf(id);
    for (const [id, i] of this.index) {
      const tint = this.tintShare(id);
      const w = this.weights(id);
      this.fromLit[i] = w[0]!;
      this.fromSink[i] = w[1]!;
      this.fromTint[i] = tint;
    }
    this.fromShares.set(this.lastShares);
    this.planLines();
    const held = new Map<string, HeldLine>();
    for (let i = 0; i < this.drawnCount; i += 1) {
      const d = this.drawn[i]!;
      held.set(d.line.key, { line: d.line, reach: d.reach });
    }
    this.fromLines = held;
    this.currentKeys.clear();
    for (const line of attention.lines) this.currentKeys.add(line.key);
    const sameLitFocus = this.current.lit !== null && this.current.focusId === attention.focusId;
    const pointed = attention.lit !== null && !attention.selected && !sameLitFocus;
    this.previous = this.current;
    this.current = attention;
    this.changedAt = now;
    this.exiting = attention.lit === null;
    this.delays = this.exiting ? NO_DELAYS : delaysOf(attention);
    this.startAt = now + (pointed ? FLAT_MOTION.hoverIntentMs : 0);
    let wave = 0;
    for (const delay of this.delays.values()) wave = Math.max(wave, delay);
    const entry = Math.max(FLAT_MOTION.exitMs, wave + Math.max(FLAT_MOTION.riseMs, FLAT_MOTION.drawMs));
    this.endAt = reducedMotion ? now : this.startAt + (this.exiting ? FLAT_MOTION.exitMs : entry);
  }
}

const motions = new WeakMap<object, GraphMotion>();

/** The attention clock of one world, created settled on its first attention. */
export function graphMotionOf(worldKey: object, attention: GraphAttention): GraphMotion {
  let motion = motions.get(worldKey);
  if (!motion) motions.set(worldKey, (motion = new GraphMotion(attention)));
  return motion;
}

