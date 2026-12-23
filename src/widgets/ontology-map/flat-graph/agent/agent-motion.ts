import { STAGGER } from "@/shared/motion";
import { pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";

import { NO_AGENT_MARKS, type AgentMarks, type AgentRing } from "../../model/ambient/agent-marks/agent-marks";
import type { Box, Point } from "../../dial/dial-shapes";
import { along, MS, send, still, valueOf, type Tween } from "./tween";

/** A ring that jumped more often than this could not be read, so a call that comes sooner is passed over for the newest. */
export const TRIP_EVERY_MS = 700;
/** Before this a quick call would flash its words; shown, they stay long enough to read. */
export const TAG_AFTER_MS = 200;
export const TAG_KEPT_MS = 700;
/** Just before the ring lands, so the place turns under it. */
const PLACE_LIGHTS_AFTER_MS = 280;
const TAIL_BEHIND_MS = 70;
const WHITES_KEPT_MS = MS.expressive;
const BUSY_CALLS = 12;
const BUSY_WITHIN_MS = 10_000;
const BUSY_ENDS_AFTER_MS = 3_000;
/** The most places that light one after another; the rest light together with the last of them. */
export const WAVE_PLACES = 24;
const WIDENING_MAX = 3;
/** Marks told longer ago than this are drawn at rest: nobody watched them arrive. */
const STALE_NEWS_MS = 1_000;
const SLOW_FRAME_MS = 33;
/** What a slow machine gives up, one step at a time, for the rest of the turn. */
const DROP = { widening: 1, burstFades: 2, wave: 3, glide: 4 } as const;

export const RING_DOT_PX = 3;
export const RING_GAP_PX = 3.5;
const WAITING_GAP_PX = 4;
const RING_OPEN_PX = 2;
const RING_FINISHED_PX = 1;
/** Fainter than this it read as gone at the size a person sees it. */
const RING_FINISHED_ALPHA = 0.7;
const RING_WAITING_PX = 3;
const BURST_ALPHA = 0.9;
export const WIDENING_FROM_PX = 3;
export const WIDENING_BY_PX = 22;
const WIDENING_ALPHA = 0.55;

/** What a concept's mark is made of, each 0 to 1: how white, how settled, how far its core and its rim are teal. */
export interface MarkInk { read: number; earlier: number; core: number; rim: number }

interface PlaceInks { read: Tween; earlier: Tween; core: Tween; rim: Tween }

/** Where a trip starts: a concept, or a point of the map when the ring was between two. */
type TripStart = { concept: string } | { x: number; y: number };

interface RingState {
  agentId: string;
  /** The call the ring stands for: what its tag says. */
  call: AgentRing;
  /** When the call was first told, and when it was told over. */
  toldAt: number;
  overAt: number | null;
  tripAt: number;
  start: TripStart | null;
  glides: boolean;
  /** Set once the ring leaves. */
  goneAt: number | null;
  px: Tween;
  alpha: Tween;
  waiting: Tween;
}

/** A ring as one frame draws it. `concept` null while it travels. */
export interface RingFrame {
  agentId: string;
  concept: string;
  /** Ring radius past the disc's own, `share` of the way from the dot it opened from. */
  gapPx: number;
  share: number;
  px: number;
  alpha: number;
  waiting: number;
  /** Set while it travels: the head and the tail as shares of the way from `start`. */
  trip: { start: TripStart; head: number; tail: number } | null;
}

/** A ring as the last frame painted it, in canvas px. `drawn` false: the map holds no mark for its concept now. */
export interface RingSpot { x: number; y: number; r: number; drawn: boolean }

export interface CircleFrame { concept: string; share: number; alpha: number }

/** What the tag beside a ring has to say, and from when until when. */
export interface TagTurn { agentId: string; call: AgentRing; showAt: number; hideAt: number | null; gone: boolean }

interface Scene {
  now: number;
  free: Box;
  chrome: readonly Box[];
  /** Where a concept stands on screen, for telling what is out of view. */
  screenOf(concept: string): Point | null;
  reducedMotion: boolean;
  /** Where the map lays the concept out, for "nearest first". */
  homeOf(concept: string): Point | undefined;
}

/**
 * The clocks of the agents' marks on the Flat map. The store says what is true; this says how it
 * arrives: one trip at a time, white in a wave, teal that settles. It asks for a frame only while
 * one of its clocks runs, and sets a timer for the next one that will.
 */
export class AgentMotion {
  private marks: AgentMarks = NO_AGENT_MARKS;
  private readonly inks = new Map<string, PlaceInks>();
  private readonly rings = new Map<string, RingState>();
  private readonly wanted = new Map<string, { call: AgentRing; toldAt: number; overAt: number | null }>();
  private readonly bursts = new Map<string, Tween>();
  private widening: { concept: string; at: number }[] = [];
  private swapped: { ring: RingState; concept: string; at: number }[] = [];
  private readonly mappedOf = new Map<string, { turnId: string; count: number }>();
  private started: number[] = [];
  private busy = false;
  private dropped = 0;
  private slowFrames = 0;
  private drawnAt = Number.NaN;
  private asked = false;
  private moving = false;
  private wakeAt = Number.POSITIVE_INFINITY;
  private timer: CancelDelay | null = null;
  private still = true;
  private stepped = false;
  private reduced = false;
  private pending: { marks: AgentMarks; at: number } | null = null;
  private homeOf: Scene["homeOf"] = () => undefined;
  private screenOf: Scene["screenOf"] = () => null;
  /** How far an element a ring stands on is brought out of its closed group. */
  private readonly outs = new Map<string, Tween>();
  /** Where each ring stood in the last painted frame, for the tag beside it. */
  readonly spots = new Map<string, RingSpot>();
  /** The free map the last frame drew in, and the chrome standing over it. */
  room: { free: Box | null; chrome: readonly Box[] } = { free: null, chrome: [] };
  private onPainted: (() => void) | null = null;

  private readonly requestFrame: () => void;

  constructor(requestFrame: () => void) {
    this.requestFrame = requestFrame;
  }

  /** Whether the map must be painted for the agents' sake: something was told, or a clock runs. */
  get wantsFrame(): boolean {
    return this.asked || this.moving;
  }

  /** Tells `listener` after every painted frame, so what stands beside a ring moves with it. */
  watchPaint(listener: () => void): () => void {
    this.onPainted = listener;
    return () => { if (this.onPainted === listener) this.onPainted = null; };
  }

  /** Call after every painted frame, Flat's or not: a frame that drew no Flat map has nothing to keep it awake for. */
  endFrame(): void {
    if (!this.stepped) {
      this.asked = false;
      this.moving = false;
      this.spots.clear();
    }
    this.stepped = false;
    this.onPainted?.();
  }

  get stepsDropped(): number {
    return this.dropped;
  }

  /** Shows `marks` as they stand, with nothing arriving: the map was just opened, or its folder changed. */
  rest(marks: AgentMarks): void {
    this.inks.clear();
    this.rings.clear();
    this.outs.clear();
    this.wanted.clear();
    this.bursts.clear();
    this.widening = [];
    this.swapped = [];
    this.mappedOf.clear();
    this.started = [];
    this.busy = false;
    this.marks = NO_AGENT_MARKS;
    this.still = true;
    this.pending = { marks, at: 0 };
    this.ask();
  }

  /** The marks changed at `at`; the next frame starts their clocks from then, not from itself. */
  tell(marks: AgentMarks, at: number): void {
    this.pending = { marks, at };
    this.ask();
  }

  stop(): void {
    this.timer?.();
    this.timer = null;
  }

  private ask(): void {
    this.asked = true;
    this.requestFrame();
  }

  /** Brings every clock to this frame. Call once per painted frame, before anything is read. */
  step(scene: Scene): void {
    const { now } = scene;
    this.reduced = scene.reducedMotion;
    this.homeOf = scene.homeOf;
    this.screenOf = scene.screenOf;
    this.room = { free: scene.free, chrome: scene.chrome };
    this.stepped = true;
    this.watchPace(now);
    this.asked = false;
    this.moving = false;
    this.wakeAt = Number.POSITIVE_INFINITY;
    if (this.pending) {
      const { marks, at } = this.pending;
      this.pending = null;
      this.take(marks, this.still || now - at > STALE_NEWS_MS ? { ...scene, now: Number.NEGATIVE_INFINITY } : { ...scene, now: Math.min(at, now) });
      this.still = false;
    }
    this.stepRings(now, scene.reducedMotion);
    this.settle(now);
    this.sleepUntilWake(now);
  }

  /** Two frames in a row this late, and the machine cannot keep up with all of it. */
  private watchPace(now: number): void {
    const late = this.moving && now - this.drawnAt > SLOW_FRAME_MS;
    this.slowFrames = late ? this.slowFrames + 1 : 0;
    if (this.slowFrames >= 2) {
      this.dropped = Math.min(DROP.glide, this.dropped + 1);
      this.slowFrames = 0;
    }
    this.drawnAt = now;
  }

  private sleepUntilWake(now: number): void {
    this.stop();
    if (this.moving || this.wakeAt === Number.POSITIVE_INFINITY) return;
    this.timer = pollAgain(() => {
      this.timer = null;
      this.ask();
    }, this.wakeAt - now);
  }

  /** Notes a clock that starts at `at` and runs `ms`, so the loop stays awake for it and no longer. */
  private runTween(now: number, tween: Tween): void {
    if (now < tween.at && tween.before) this.run(now, tween.before.at, tween.before.ms);
    this.run(now, tween.at, tween.from === tween.to ? 0 : tween.ms);
  }

  private run(now: number, at: number, ms: number): void {
    if (ms <= 0 ? now >= at : now >= at + ms) return;
    if (now < at) this.wakeAt = Math.min(this.wakeAt, at);
    else this.moving = true;
  }

  private inksOf(concept: string): PlaceInks {
    let inks = this.inks.get(concept);
    if (!inks) this.inks.set(concept, (inks = { read: still(0), earlier: still(0), core: still(0), rim: still(0) }));
    return inks;
  }

  private take(marks: AgentMarks, scene: Scene): void {
    const { now: at, reducedMotion } = scene;
    const atRest = at === Number.NEGATIVE_INFINITY;
    const cut = reducedMotion || atRest;
    const ms = (value: number) => (cut ? 0 : value);
    this.noteCalls(marks, at);
    this.noteRings(marks, at);
    this.lightReads(marks, scene, cut);

    for (const [concept, reach] of marks.changed) {
      const inks = this.inksOf(concept);
      const isNew = inks.rim.to === 0;
      send(inks.rim, 1, at, ms(MS.settle));
      send(inks.core, reach === "itself" ? 1 : 0, at, ms(MS.settle));
      if (isNew && !cut && this.dropped < DROP.widening) this.widening = [...this.widening, { concept, at }].slice(-WIDENING_MAX);
    }
    for (const [concept, inks] of this.inks) if (!marks.changed.has(concept)) {
      send(inks.rim, 0, at, ms(MS.settle), true);
      send(inks.core, 0, at, ms(MS.settle), true);
    }
    this.marks = marks;
  }

  /** Counts the calls that named a place, which is what makes a turn busy; a new turn starts the count over. */
  private noteCalls(marks: AgentMarks, at: number): void {
    for (const run of marks.runs) {
      const known = this.mappedOf.get(run.agentId);
      if (known?.turnId !== run.turnId) {
        this.dropped = 0;
        this.slowFrames = 0;
      }
      const before = known?.turnId === run.turnId ? known.count : 0;
      this.mappedOf.set(run.agentId, { turnId: run.turnId, count: run.mapped });
      if (at === Number.NEGATIVE_INFINITY || run.mapped <= before) continue;
      if (at - (this.started.at(-1) ?? at) > BUSY_ENDS_AFTER_MS) {
        this.busy = false;
        this.started = [];
      }
      for (let i = before; i < run.mapped; i += 1) this.started.push(at);
      this.started = this.started.filter((startedAt) => at - startedAt <= BUSY_WITHIN_MS);
      if (this.started.length >= BUSY_CALLS) this.busy = true;
    }
  }

  private noteRings(marks: AgentMarks, at: number): void {
    const stands = new Set(marks.rings.map((ring) => ring.agentId));
    for (const agentId of this.wanted.keys()) if (!stands.has(agentId)) {
      this.wanted.delete(agentId);
      const ring = this.rings.get(agentId);
      if (ring && ring.goneAt === null) ring.goneAt = at;
    }
    for (const call of marks.rings) {
      const known = this.wanted.get(call.agentId);
      const same = known?.call.callId === call.callId && known.call.concept === call.concept;
      const over = call.state === "finished" ? (same ? known.overAt ?? at : at) : null;
      this.wanted.set(call.agentId, { call, toldAt: same ? known.toldAt : at, overAt: over });
    }
  }

  private lightReads(marks: AgentMarks, scene: Scene, cut: boolean): void {
    const { now: at } = scene;
    const ms = (value: number) => (cut ? 0 : value);
    const lit = [...marks.read.keys()].filter((concept) => (this.inks.get(concept)?.read.to ?? 0) === 0 || (marks.read.get(concept) === "newest" && this.marks.read.get(concept) !== "newest"));
    const waits = this.waitsOf(lit, scene, cut);
    for (const [concept, state] of marks.read) {
      const inks = this.inksOf(concept);
      const from = at + (waits.get(concept) ?? 0);
      send(inks.read, 1, from, ms(MS.settle));
      if (state === "newest") send(inks.earlier, 0, from, ms(MS.settle));
      else send(inks.earlier, 1, at, ms(MS.slow));
    }
    const over = !marks.runs.some((run) => run.phase === "running");
    for (const [concept, inks] of this.inks) if (!marks.read.has(concept)) {
      // At the end of a turn what it read stays a moment and then goes slowly; a call that failed is taken back.
      if (over) send(inks.read, 0, at + (at === Number.NEGATIVE_INFINITY ? 0 : WHITES_KEPT_MS), ms(MS.choreography), true);
      else send(inks.read, 0, at, ms(MS.settle), true);
    }
  }

  /** How long each newly read place waits: one for the ring that is coming, many for the wave that starts at it. */
  private waitsOf(concepts: readonly string[], scene: Scene, cut: boolean): ReadonlyMap<string, number> {
    const waits = new Map<string, number>();
    if (cut || concepts.length === 0) return waits;
    if (concepts.length === 1) {
      const concept = concepts[0]!;
      const comes = [...this.wanted.values()].some(({ call }) => {
        const ring = this.rings.get(call.agentId);
        const here = ring && ring.goneAt === null;
        return call.concept === concept && !(here && ring.call.concept === concept) && (!here || scene.now - ring.tripAt >= TRIP_EVERY_MS);
      });
      if (comes && !this.busy && this.dropped < DROP.glide) waits.set(concept, PLACE_LIGHTS_AFTER_MS);
      return waits;
    }
    if (this.dropped >= DROP.wave) return waits;
    const ring = [...this.rings.values()].find((state) => state.goneAt === null);
    const from = scene.homeOf(ring?.call.concept ?? concepts[0]!);
    const distance = (concept: string) => {
      const home = scene.homeOf(concept);
      return home && from ? Math.hypot(home.x - from.x, home.y - from.y) : 0;
    };
    const step = Math.min(STAGGER * 1000, MS.expressive / concepts.length);
    [...concepts].sort((a, b) => distance(a) - distance(b)).forEach((concept, i) => waits.set(concept, Math.min(i, WAVE_PLACES - 1) * step));
    return waits;
  }

  private stepRings(now: number, reducedMotion: boolean): void {
    for (const [agentId, want] of this.wanted) {
      const ring = this.rings.get(agentId);
      if (!ring || ring.goneAt !== null) this.appear(agentId, want, reducedMotion);
      else if (ring.call.concept === want.call.concept) {
        if (ring.call.callId !== want.call.callId) ring.toldAt = want.toldAt;
        ring.call = want.call;
        ring.overAt = want.overAt;
      } else if (want.call.state === "waiting" || now - ring.tripAt >= TRIP_EVERY_MS) this.travel(ring, want, now, reducedMotion);
      else {
        // The ring is still on its last trip's place; that call is no longer what the agent is on.
        ring.overAt ??= want.toldAt;
        this.wakeAt = Math.min(this.wakeAt, ring.tripAt + TRIP_EVERY_MS);
      }
      this.weigh(this.rings.get(agentId)!, now, reducedMotion);
    }
  }

  private appear(agentId: string, { call, toldAt, overAt }: { call: AgentRing; toldAt: number; overAt: number | null }, reducedMotion: boolean): void {
    this.rings.set(agentId, {
      agentId, call, toldAt, overAt, tripAt: toldAt, start: null, glides: false, goneAt: null,
      px: still(call.state === "waiting" ? RING_WAITING_PX : RING_OPEN_PX), alpha: still(1), waiting: still(call.state === "waiting" ? 1 : 0),
    });
    if (toldAt !== Number.NEGATIVE_INFINITY || reducedMotion || overAt === null) return;
    const ring = this.rings.get(agentId)!;
    ring.px = still(RING_FINISHED_PX);
    ring.alpha = still(RING_FINISHED_ALPHA);
  }

  private travel(ring: RingState, { call, toldAt, overAt }: { call: AgentRing; toldAt: number; overAt: number | null }, now: number, reducedMotion: boolean): void {
    const between = this.pointBetween(ring, now);
    const from = ring.call.concept;
    // A call told while the ring could already go starts its trip then; one that waited its turn starts now.
    const at = toldAt - ring.tripAt >= TRIP_EVERY_MS && call.state !== "waiting" ? toldAt : now;
    ring.glides = !reducedMotion && !this.busy && this.dropped < DROP.glide;
    if (!ring.glides && !reducedMotion) this.swapped.push({ ring: { ...ring }, concept: from, at });
    ring.start = between ?? { concept: from };
    ring.call = call;
    ring.toldAt = toldAt;
    ring.overAt = overAt;
    ring.tripAt = at;
    const waiting = call.state === "waiting";
    // On the way it is a dot, so it opens at the weight its new place asks.
    ring.px = still(waiting ? RING_WAITING_PX : RING_OPEN_PX);
    ring.alpha = still(1);
    ring.waiting = still(waiting ? 1 : 0);
  }

  /** The point of the map a ring is at while it travels, as shares between two places; null when it stands on one. */
  private pointBetween(ring: RingState, now: number): { x: number; y: number } | null {
    if (!ring.glides || !ring.start || now >= ring.tripAt + MS.slow) return null;
    const a = "concept" in ring.start ? this.homeOf(ring.start.concept) : ring.start;
    const b = this.homeOf(ring.call.concept);
    if (!a || !b) return null;
    const share = along(now, ring.tripAt, MS.slow);
    return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
  }

  private landsAt(ring: RingState): number {
    return ring.tripAt + (ring.glides ? MS.slow : 0);
  }

  private weigh(ring: RingState, now: number, reducedMotion: boolean): void {
    const ms = (value: number) => (reducedMotion ? 0 : value);
    const waiting = ring.call.state === "waiting" && ring.overAt === null;
    // A call over in an instant would leave the ring thin before it landed: it thins when its words go.
    const thinAt = ring.overAt === null ? null : Math.max(ring.overAt, ring.toldAt + TAG_KEPT_MS);
    if (thinAt !== null && now < thinAt) this.wakeAt = Math.min(this.wakeAt, thinAt);
    const thin = thinAt !== null && now >= thinAt;
    send(ring.waiting, waiting ? 1 : 0, now, ms(MS.base));
    // It thins faster than it lands: with the trip before it, one read stays within its paint budget.
    send(ring.px, waiting ? RING_WAITING_PX : thin ? RING_FINISHED_PX : RING_OPEN_PX, thin ? thinAt : now, ms(MS.base), thin);
    send(ring.alpha, thin ? RING_FINISHED_ALPHA : 1, thin ? thinAt : now, ms(MS.base), thin);
  }

  /** Lets go of what has ended and notes every clock still to run. */
  private settle(now: number): void {
    for (const [concept, inks] of this.inks) {
      let gone = true;
      for (const tween of [inks.read, inks.earlier, inks.core, inks.rim]) {
        this.runTween(now, tween);
        if (tween !== inks.earlier && (tween.to !== 0 || now < tween.at + tween.ms)) gone = false;
      }
      if (gone) this.inks.delete(concept);
    }
    for (const [agentId, ring] of this.rings) {
      if (ring.goneAt !== null) {
        if (this.reduced || now >= ring.goneAt + MS.settle) this.rings.delete(agentId);
        else this.moving = true;
        continue;
      }
      this.run(now, ring.tripAt, this.reduced ? 0 : ring.glides ? MS.slow + MS.base : ring.start ? MS.base : MS.settle);
      for (const tween of [ring.px, ring.alpha, ring.waiting]) this.runTween(now, tween);
    }
    const stoodOn = new Set<string>();
    for (const ring of this.rings.values()) if (ring.goneAt === null) {
      stoodOn.add(ring.call.concept);
      if (!this.outs.has(ring.call.concept)) this.outs.set(ring.call.concept, still(ring.tripAt === Number.NEGATIVE_INFINITY ? 1 : 0));
    }
    for (const [concept, tween] of this.outs) {
      send(tween, stoodOn.has(concept) ? 1 : 0, now, this.reduced ? 0 : MS.settle, !stoodOn.has(concept));
      this.runTween(now, tween);
      if (tween.to === 0 && now >= tween.at + tween.ms) this.outs.delete(concept);
    }
    this.settleBursts(now);
    this.widening = this.widening.filter(({ at }) => now < at + MS.expressive);
    for (const { at } of this.widening) this.run(now, at, MS.expressive);
    this.swapped = this.swapped.filter(({ at }) => now < at + MS.fast);
    if (this.swapped.length > 0) this.moving = true;
  }

  private settleBursts(now: number): void {
    const open = new Set(this.marks.bursts.flatMap((burst) => burst.places));
    const fades = !this.reduced && this.dropped < DROP.burstFades;
    for (const concept of open) {
      let tween = this.bursts.get(concept);
      if (!tween) this.bursts.set(concept, (tween = still(0)));
      // Its ring comes with its light, so a wave carries both.
      send(tween, 1, Math.max(now, this.inks.get(concept)?.read.at ?? now), fades ? MS.settle : 0);
    }
    for (const [concept, tween] of this.bursts) {
      if (!open.has(concept)) send(tween, 0, Math.max(now, tween.at + tween.ms), fades ? MS.settle : 0, true);
      this.runTween(now, tween);
      if (tween.to === 0 && now >= tween.at + tween.ms) this.bursts.delete(concept);
    }
  }

  /** Every concept with a mark, and what its mark is made of now. */
  eachInk(now: number, visit: (concept: string, ink: MarkInk) => void): void {
    for (const [concept, inks] of this.inks) {
      visit(concept, { read: valueOf(inks.read, now), earlier: valueOf(inks.earlier, now), core: valueOf(inks.core, now), rim: valueOf(inks.rim, now) });
    }
  }

  ringFrames(now: number): RingFrame[] {
    const frames: RingFrame[] = [];
    for (const { ring, concept, at } of this.swapped) {
      frames.push({ ...this.ringFrame(ring, now), concept, trip: null, share: 1, alpha: valueOf(ring.alpha, now) * (1 - along(now, at, MS.fast, true)) });
    }
    for (const ring of this.rings.values()) frames.push(this.ringFrame(ring, now));
    return frames;
  }

  private ringFrame(ring: RingState, now: number): RingFrame {
    const waiting = valueOf(ring.waiting, now);
    const travels = ring.glides && ring.start !== null && now < ring.tripAt + MS.slow;
    const opensFor = ring.start ? MS.base : MS.settle;
    return {
      agentId: ring.agentId,
      concept: ring.call.concept,
      gapPx: RING_GAP_PX + (WAITING_GAP_PX - RING_GAP_PX) * waiting,
      share: this.reduced ? 1 : along(now, this.landsAt(ring), opensFor),
      px: valueOf(ring.px, now),
      alpha: valueOf(ring.alpha, now) * (ring.goneAt === null ? 1 : 1 - along(now, ring.goneAt, MS.settle, true)),
      waiting,
      trip: travels ? { start: ring.start!, head: along(now, ring.tripAt, MS.slow), tail: along(now, ring.tripAt + TAIL_BEHIND_MS, MS.slow) } : null,
    };
  }

  burstFrames(now: number): CircleFrame[] {
    return [...this.bursts].map(([concept, tween]) => ({ concept, share: 1, alpha: BURST_ALPHA * valueOf(tween, now) }));
  }

  wideningFrames(now: number): CircleFrame[] {
    return this.widening.map(({ concept, at }) => {
      const share = along(now, at, MS.expressive);
      return { concept, share, alpha: WIDENING_ALPHA * (1 - share) };
    });
  }

  /** How far each concept a ring stands on or just left is brought out, 0 to 1: only an element needs it. */
  eachOut(now: number, visit: (concept: string, share: number) => void): void {
    for (const [concept, tween] of this.outs) visit(concept, valueOf(tween, now));
  }

  /** Whether every place a call names is out of view: only then does the edge speak for all of them. */
  burstOutside(callId: string, free: Box): boolean {
    const places = this.marks.bursts.find((burst) => burst.callId === callId)?.places ?? [];
    return places.length > 0 && places.every((concept) => {
      const at = this.screenOf(concept);
      return at === null || at.x < free.minX || at.x > free.maxX || at.y < free.minY || at.y > free.maxY;
    });
  }

  /** What each ring's tag says. The words wait for the ring to land and stay long enough to be read. */
  tagTurns(): TagTurn[] {
    return [...this.rings.values()].map((ring) => ({
      agentId: ring.agentId,
      call: ring.call,
      showAt: Math.max(this.landsAt(ring), ring.toldAt + (ring.call.state === "waiting" ? 0 : TAG_AFTER_MS)),
      hideAt: ring.overAt === null ? null : Math.max(ring.overAt, ring.toldAt + TAG_KEPT_MS),
      gone: ring.goneAt !== null,
    }));
  }
}
