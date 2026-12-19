/**
 * What the concepts around the one in the hand do while it is dragged: a few ForceAtlas2 iterations a
 * frame on the main thread, because a drag is answered within its frame. The map's arrangement seeds
 * it, so a place a person remembers holds. The same seeds, edges and hand give the same places.
 */

import { createBodyGraph, type BodyGraph, type ForceEdgeInput, type ForceSeedNode } from "./body-graph";
import { createBoundedScope, MAX_RELAXED_BODIES, type BoundedScope } from "./bounded-scope";
import { clearForces, createRelaxationRows, relaxOnce, type RelaxationRows } from "./force-atlas2";

interface ForcePosition {
  x: number;
  y: number;
}

export interface ForceSimulation {
  /**
   * Relaxes the concepts of `restrictToIds` and the edges between them; the others neither move nor
   * act. Of more than `MAX_RELAXED_BODIES`, the nearest to the pinned concept (after the hand lets
   * go, the one pinned last) relax and the rest stand still.
   */
  tick(iterations: number, restrictToIds?: ReadonlySet<string> | null): void;
  /**
   * Where the concepts stand; `only` narrows it to those ids (unknown ids are skipped). The Map and
   * its points are written over by the next call. A caller that relies on this call to reset a
   * per-frame displacement must ask for every id it displaced.
   */
  positions(only?: ReadonlySet<string> | null): ReadonlyMap<string, Readonly<ForcePosition>>;
  /** Puts known concepts where they are given and lets go of the pin, as if made anew from them. */
  reseed(seeds: Iterable<ForceSeedNode>): void;
  /** Held fixed across ticks until `clearPin`. */
  pin(id: string, x: number, y: number): void;
  /** 1:1, no easing. */
  movePin(x: number, y: number): void;
  clearPin(): void;
  hasNode(id: string): boolean;
}

const NONE = -1;

/** The ids a caller named, as body numbers, so the same question asked again costs no Map lookup. */
interface NamedBodies {
  bodies: Int32Array;
  count: number;
  /** No ids were named, which means every concept. */
  all: boolean;
}

/** What the ticks of a drag write over instead of allocating. */
interface DragBuffers {
  rows: RelaxationRows;
  scope: BoundedScope;
  named: NamedBodies;
  /** The body of each row. */
  chosen: Int32Array;
  /** The row of each body, or `NONE`. */
  rowOf: Int32Array;
  chosenAround: number;
}

export function createForceSimulation(seeds: readonly ForceSeedNode[], edges: readonly ForceEdgeInput[]): ForceSimulation {
  const graph = createBodyGraph(seeds, edges);
  const { ids, bodyOf } = graph;
  const x = new Float64Array(ids.length);
  const y = new Float64Array(ids.length);

  let pinned = NONE;
  /** The concept pinned last, which the hand may have let go of. */
  let centre = NONE;
  // Made by the first tick, so a map nobody drags holds only its seeds.
  let drag: DragBuffers | null = null;
  /** One point per body, made once: the overlap pass changes which ids the map asks for on most frames. */
  let read: { named: NamedBodies; points: Map<string, ForcePosition>; pointOf: (ForcePosition | undefined)[] } | null = null;

  const place = (body: number, atX: number, atY: number) => {
    // A place that is no number would spread to every neighbour, so the last good one stays.
    if (!Number.isFinite(atX) || !Number.isFinite(atY)) return;
    x[body] = atX;
    y[body] = atY;
  };
  // Backwards, so the first seed of a repeated id is the one that counts.
  for (let at = seeds.length - 1; at >= 0; at -= 1) {
    const body = bodyOf.get(seeds[at].id);
    if (body !== undefined) place(body, seeds[at].x, seeds[at].y);
  }

  const noneNamed = (): NamedBodies => ({ bodies: new Int32Array(ids.length), count: NONE, all: false });
  /** Takes in the ids asked for; returns false when they are the ones of the last call, in the same order. */
  const name = (named: NamedBodies, wanted: ReadonlySet<string> | null): boolean => {
    if (isNamed(named, wanted)) return false;
    named.all = wanted === null;
    named.count = 0;
    for (const id of wanted ?? ids) {
      const body = bodyOf.get(id);
      if (body !== undefined) named.bodies[named.count++] = body;
    }
    return true;
  };
  const isNamed = (named: NamedBodies, wanted: ReadonlySet<string> | null): boolean => {
    if (wanted === null || named.all) return named.all && wanted === null;
    let at = 0;
    for (const id of wanted) {
      if (at < named.count && ids[named.bodies[at]] === id) at += 1;
      else if (bodyOf.has(id)) return false;
    }
    return at === named.count;
  };

  const startDrag = (): DragBuffers => ({
    rows: createRelaxationRows(Math.min(MAX_RELAXED_BODIES, ids.length)),
    scope: createBoundedScope(graph),
    named: noneNamed(),
    chosen: new Int32Array(ids.length),
    rowOf: new Int32Array(ids.length).fill(NONE),
    chosenAround: NONE,
  });

  /** Chooses the bodies that relax and lists their springs; both hold while the same ids are asked for around the same concept. */
  const choose = (buffers: DragBuffers, wanted: ReadonlySet<string> | null) => {
    const { rows, named, chosen, rowOf } = buffers;
    const changed = name(named, wanted);
    if (!changed && (named.count <= MAX_RELAXED_BODIES || buffers.chosenAround === centre)) return;
    for (let row = 0; row < rows.count; row += 1) rowOf[chosen[row]] = NONE;
    chosen.set(named.bodies);
    buffers.chosenAround = centre;
    rows.count = buffers.scope.cut(chosen, named.count, centre === NONE ? chosen[0] : centre);
    for (let row = 0; row < rows.count; row += 1) rowOf[chosen[row]] = row;
    listSprings(rows, graph, chosen, rowOf);
  };

  return {
    tick(iterations, restrictToIds = null) {
      if (iterations <= 0 || ids.length === 0) return;
      drag ??= startDrag();
      choose(drag, restrictToIds);
      const { rows, chosen, rowOf } = drag;
      if (rows.count === 0) return;
      for (let row = 0; row < rows.count; row += 1) {
        rows.x[row] = x[chosen[row]];
        rows.y[row] = y[chosen[row]];
      }
      rows.heldRow = pinned === NONE ? NONE : rowOf[pinned];
      clearForces(rows);
      for (let iteration = 0; iteration < iterations; iteration += 1) relaxOnce(rows);
      for (let row = 0; row < rows.count; row += 1) place(chosen[row], rows.x[row], rows.y[row]);
    },
    positions(only = null) {
      read ??= { named: noneNamed(), points: new Map(), pointOf: new Array<ForcePosition | undefined>(ids.length).fill(undefined) };
      const { named, points, pointOf } = read;
      const changed = name(named, only);
      if (changed) points.clear();
      for (let at = 0; at < named.count; at += 1) {
        const body = named.bodies[at];
        const point = (pointOf[body] ??= { x: 0, y: 0 });
        point.x = x[body];
        point.y = y[body];
        if (changed) points.set(ids[body], point);
      }
      return points;
    },
    reseed(from) {
      pinned = NONE;
      centre = NONE;
      for (const seed of from) {
        const body = bodyOf.get(seed.id);
        if (body !== undefined) place(body, seed.x, seed.y);
      }
    },
    pin(id, atX, atY) {
      const body = bodyOf.get(id);
      if (body === undefined) return;
      pinned = body;
      centre = body;
      place(body, atX, atY);
    },
    movePin(atX, atY) {
      if (pinned !== NONE) place(pinned, atX, atY);
    },
    clearPin() {
      pinned = NONE;
    },
    hasNode: (id) => bodyOf.has(id),
  };
}

/** Every edge between two rows, once, from its earlier row; a row weighs 1 plus its springs. Grows `springs` when a scope has more than any before. */
function listSprings(rows: RelaxationRows, { firstNeighbour, neighbours }: BodyGraph, chosen: Int32Array, rowOf: Int32Array): void {
  let springs = 0;
  rows.mass.fill(1, 0, rows.count);
  for (let row = 0; row < rows.count; row += 1) {
    const body = chosen[row];
    for (let next = firstNeighbour[body]; next < firstNeighbour[body + 1]; next += 1) {
      const other = rowOf[neighbours[next]];
      if (other <= row) continue;
      if (springs * 2 === rows.springs.length) {
        const wider = new Int32Array(rows.springs.length * 2);
        wider.set(rows.springs);
        rows.springs = wider;
      }
      rows.springs[springs * 2] = row;
      rows.springs[springs * 2 + 1] = other;
      rows.mass[row] += 1;
      rows.mass[other] += 1;
      springs += 1;
    }
  }
  rows.springCount = springs;
}
