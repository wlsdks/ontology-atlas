import { STAGGER } from "@/shared/motion";
import { cubicBezierAt } from "@/shared/motion/ease";
import { MOTION_EASE_PLACE } from "@/shared/motion/tokens";

import { WAVE_PLACES } from "../agent/agent-motion";
import { DROP, FrameClock } from "../agent/frame-clock";
import { along, MS } from "../agent/tween";
import type { MapChange, Relation, RemovedConcept } from "./map-change";

const DISC_LANDS_AFTER_MS = MS.settle;
const NAME_AFTER_MS = MS.slow;
/** When a new line, a new relation and a removed outline begin to give up their colour, and how long that takes. */
const KEPT_MS = 1_400;
const FADE_MS = MS.expressive;
const LANDED_MS = DISC_LANDS_AFTER_MS + MS.slow;
const RELATION_AFTER_MS = MS.base;
/** The relations that draw themselves and carry a light; any more of one save stand finished. */
const DRAWING_MAX = 4;
/** The relations and the outlines that stand at once, the newest. */
const STANDING_MAX = 24;

interface Birth { at: number; owner: string | null }
interface NewRelation extends Relation { at: number; drawMs: number; keptUntil: number; /** Set once nothing keeps its colour. */ leavesAt: number | null }
interface Gone<Of> { of: Of; at: number }

/** How far a new relation is drawn from its source, 0 before its turn, and how much of its colour it keeps. */
export interface RelationFrame { key: string; from: string; to: string; reach: number; alpha: number }

interface Scene {
  now: number;
  reducedMotion: boolean;
  /** Whether an agent's last request changed the concept: its mark stays until the next one. */
  agentChanged(concept: string): boolean;
}

/**
 * The clocks of what a save brings to an open Flat map: a line grows to each new concept and its
 * disc lands, a new relation is drawn from its source, and what left stays a moment as an outline.
 * Every moment is counted from the save, so nothing here waits on a frame or on the person.
 */
export class ArrivalMotion {
  private births = new Map<string, Birth>();
  private relations: NewRelation[] = [];
  private outlines: Gone<RemovedConcept>[] = [];
  private cuts: Gone<Relation>[] = [];
  private lit: { key: string; at: number; relations: readonly Relation[] } | null = null;
  private now = 0;
  private reduced = false;
  private stepped = false;
  private readonly clock: FrameClock;

  constructor(requestFrame: () => void) {
    this.clock = new FrameClock(requestFrame);
  }

  get wantsFrame(): boolean {
    return this.clock.wantsFrame;
  }

  /** Itself while anything of it still shows, else null, so a map at rest asks it nothing. */
  showing(): this | null {
    return this.births.size + this.relations.length + this.outlines.length + this.cuts.length > 0 ? this : null;
  }

  /** What a save changed on the map a person is looking at. */
  arrive({ born, related, removed, unrelated }: MapChange, at: number): void {
    if (born.length + related.length + removed.length + unrelated.length === 0) return;
    const step = this.clock.dropped >= DROP.wave ? 0 : Math.min(STAGGER * 1000, MS.expressive / Math.max(1, born.length));
    const back = new Set(born.map(({ id }) => id));
    this.outlines = this.outlines.filter(({ of }) => !back.has(of.id));
    born.forEach(({ id, owner }, i) => {
      const after = at + Math.min(i, WAVE_PLACES - 1) * step;
      // What a new concept holds grows out of it once its disc is on its way in.
      const holder = owner !== null && back.has(owner) ? this.births.get(owner)!.at + DISC_LANDS_AFTER_MS : after;
      this.births.set(id, { at: Math.max(after, holder), owner });
    });
    const landed = (id: string) => (back.has(id) ? this.births.get(id)!.at + LANDED_MS : at);
    const draws = related.slice(0, DRAWING_MAX);
    const drawAt = Math.max(at + RELATION_AFTER_MS, ...draws.flatMap(({ from, to }) => [landed(from), landed(to)]));
    this.cuts = this.cuts.filter(({ of }) => !related.some(({ key }) => key === of.key));
    this.relations = [
      ...this.relations.filter((known) => !unrelated.some(({ key }) => key === known.key)),
      ...related.map((relation, i) => {
        const drawMs = i < DRAWING_MAX ? MS.expressive : 0;
        return { ...relation, at: drawAt, drawMs, keptUntil: drawAt + KEPT_MS, leavesAt: null };
      }),
    ].slice(-STANDING_MAX);
    if (draws.length > 0) this.lit = { key: `arrival:${at}`, at: drawAt + MS.expressive, relations: draws };
    this.outlines = [...this.outlines, ...removed.map((of) => ({ of, at }))].slice(-STANDING_MAX);
    this.cuts = [...this.cuts, ...unrelated.map((of) => ({ of, at }))].slice(-STANDING_MAX);
    this.clock.ask();
  }

  /** Brings every clock to this frame. Call once per painted Flat frame, before anything is read. */
  step({ now, reducedMotion, agentChanged }: Scene): void {
    this.clock.begin(now);
    this.now = now;
    this.reduced = reducedMotion;
    this.stepped = true;
    const { clock } = this;
    for (const [id, { at }] of this.births) {
      if (now >= at + KEPT_MS + FADE_MS) this.births.delete(id);
      else {
        clock.run(now, at, reducedMotion ? 0 : LANDED_MS);
        this.noteFade(at + KEPT_MS);
      }
    }
    for (const relation of this.relations) {
      if (relation.leavesAt === null && now >= relation.keptUntil && !agentChanged(relation.from)) relation.leavesAt = Math.max(relation.keptUntil, now - FADE_MS / 2);
      clock.run(now, relation.at, reducedMotion ? 0 : relation.drawMs);
      if (relation.leavesAt !== null) this.noteFade(relation.leavesAt);
      else if (now < relation.keptUntil) clock.wake(relation.keptUntil);
    }
    this.relations = this.relations.filter(({ leavesAt }) => leavesAt === null || now < leavesAt + FADE_MS);
    const stands = ({ at }: { at: number }) => now < at + KEPT_MS + FADE_MS;
    this.outlines = this.outlines.filter(stands);
    this.cuts = this.cuts.filter(stands);
    for (const { at } of [...this.outlines, ...this.cuts]) {
      clock.run(now, at, reducedMotion ? 0 : MS.slow);
      this.noteFade(at + KEPT_MS);
    }
    if (this.lit && now >= this.lit.at + KEPT_MS) this.lit = null;
    clock.end(now);
  }

  /** Call after every painted frame, Flat's or not, as `AgentMotion.endFrame`. */
  endFrame(): void {
    if (!this.stepped) this.clock.sleep();
    this.stepped = false;
  }

  stop(): void {
    this.clock.stop();
  }

  /** Another folder is on the map: nothing of the last one's saves is drawn on it. */
  forget(): void {
    this.births.clear();
    [this.relations, this.outlines, this.cuts, this.lit] = [[], [], [], null];
    this.clock.stop();
  }

  /** The person's own selection lights the map now, so the new relations' light does not come back after it. */
  dropLight(): void {
    this.lit = null;
  }

  /** Lets a removed concept's outline go: something else stands where it stood. */
  clearOutline(id: string): void {
    this.outlines = this.outlines.filter(({ of }) => of.id !== id);
  }

  /** A colour that leaves from `at`; with reduced motion it is there until the end and then gone. */
  private noteFade(at: number): void {
    if (this.reduced) this.clock.wake(at + FADE_MS);
    else this.clock.run(this.now, at, FADE_MS);
  }

  private fade(at: number): number {
    return this.reduced ? 1 : 1 - along(this.now, at, FADE_MS);
  }

  /** How far the line to a new concept has grown, 1 for any other. */
  reachOf(id: string): number {
    const birth = this.births.get(id);
    return birth === undefined || this.reduced ? 1 : along(this.now, birth.at, MS.slow);
  }

  /** The share of its size a concept's mark has landed at, a little past 1 on the way. */
  sizeOf(id: string): number {
    const birth = this.births.get(id);
    if (birth === undefined || this.reduced) return 1;
    return cubicBezierAt(MOTION_EASE_PLACE, (this.now - birth.at - DISC_LANDS_AFTER_MS) / MS.slow);
  }

  nameShareOf(id: string): number {
    const birth = this.births.get(id);
    return birth === undefined || this.reduced ? 1 : along(this.now, birth.at + NAME_AFTER_MS, MS.settle);
  }

  /** How far a concept still wears the colour of a new one, 0 for any other. */
  newnessOf(id: string): number {
    const birth = this.births.get(id);
    return birth === undefined ? 0 : this.fade(birth.at + KEPT_MS);
  }

  eachBorn(visit: (id: string, owner: string | null, newness: number) => void): void {
    for (const [id, { owner }] of this.births) visit(id, owner, this.newnessOf(id));
  }

  relationFrames(): RelationFrame[] {
    return this.relations.map(({ key, from, to, at, drawMs, leavesAt }) => ({
      key, from, to,
      reach: this.reduced || drawMs === 0 ? (this.now >= at ? 1 : 0) : along(this.now, at, drawMs),
      alpha: leavesAt === null ? 1 : this.fade(leavesAt),
    }));
  }

  /** The relations just drawn whole, for the light layer to run along once; null when there are none. */
  light(): { key: string; relations: readonly Relation[] } | null {
    return this.lit !== null && !this.reduced && this.clock.dropped < DROP.widening && this.now >= this.lit.at ? this.lit : null;
  }

  /** The outlines, and how far each still keeps its room: whole until it fades. */
  outlineFrames(): { of: RemovedConcept; alpha: number; stays: number }[] {
    return this.outlines.map(({ of, at }) => ({ of, alpha: this.leftAlpha(at), stays: this.fade(at + KEPT_MS) }));
  }

  cutFrames(): { of: Relation; alpha: number }[] {
    return this.cuts.map(({ of, at }) => ({ of, alpha: this.leftAlpha(at) }));
  }

  private leftAlpha(at: number): number {
    return this.reduced ? 1 : along(this.now, at, MS.slow) * this.fade(at + KEPT_MS);
  }
}
