/**
 * Routes over the hex board's lattice, which Rust builds with the board
 * (`src-tauri/crates/map-layout/src/hex/lattice.rs`). They are laid here because they depend on
 * what the pointer is over and on the chrome over the map, in slices of the frame that draws them.
 * Routes never cross a tile because the lattice has no edge over an occupied face. Multi-source
 * Dijkstra on a binary heap, O((V + E) log V). A shared ledger makes same-bundle edges cost ×0.5
 * and other-bundle edges ×`otherPenalty`.
 */

import type { HexLattice } from "../hex-board-shapes";

export interface HexRoute {
  /** Source terminal first. */
  nodes: readonly number[];
  points: { x: number; y: number }[];
  /** The arrival notch points into it. */
  targetId: string;
  sourceId: string;
  /**
   * The open lattice had no way to the target, so this runs as far toward it as it can; drawn
   * as a stub pointing at the target, never as an arrival.
   */
  stub?: boolean;
}

/**
 * Keeps routes out of the chrome: a closed node is never entered, and a tile whose every
 * terminal is closed can neither send nor receive.
 */
export function closedNodes(lattice: HexLattice, open: (x: number, y: number) => boolean): Uint8Array {
  const n = lattice.xs.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) if (!open(lattice.xs[i]!, lattice.ys[i]!)) out[i] = 1;
  return out;
}

interface Csr {
  start: Int32Array;
  to: Int32Array;
  cost: Float64Array;
  edge: Int32Array;
  terminal: Uint8Array;
}

interface Scratch {
  stamp: number;
  seen: Uint32Array;
  dist: Float64Array;
  previous: Int32Array;
  src: Uint32Array;
  dst: Uint32Array;
  heapCost: Float64Array;
  heapNode: Int32Array;
}

const csrs = new WeakMap<HexLattice, Csr>();
const scratches = new WeakMap<HexLattice, Scratch>();

/** Neighbours in edge order, which decides between routes of one cost. Built on the first route. O(V + E). */
function csrOf(L: HexLattice): Csr {
  let csr = csrs.get(L);
  if (csr) return csr;
  const { edgeFrom, edgeTo, edgeCost, terminal } = L;
  const n = L.xs.length;
  const start = new Int32Array(n + 1);
  for (const ends of [edgeFrom, edgeTo]) for (const node of ends) start[node + 1]! += 1;
  for (let i = 0; i < n; i += 1) start[i + 1]! += start[i]!;
  const fill = start.slice(0, n);
  const to = new Int32Array(start[n]!);
  const cost = new Float64Array(start[n]!);
  const edge = new Int32Array(start[n]!);
  for (let e = 0; e < edgeFrom.length; e += 1) {
    for (const [a, b] of [[edgeFrom[e]!, edgeTo[e]!], [edgeTo[e]!, edgeFrom[e]!]] as const) {
      const k = fill[a]!;
      fill[a] = k + 1;
      to[k] = b;
      cost[k] = edgeCost[e]!;
      edge[k] = e;
    }
  }
  csr = { start, to, cost, edge, terminal };
  csrs.set(L, csr);
  return csr;
}

/** The tile of `ids` a node opens, or an empty id. */
function ownerAmong({ firstTile, secondTile, tileIds }: HexLattice, node: number, ids: ReadonlySet<string>): string {
  return [firstTile[node]!, secondTile[node]!].map((tile) => tileIds[tile]).find((id) => id !== undefined && ids.has(id)) ?? "";
}

function scratchOf(L: HexLattice): Scratch {
  let s = scratches.get(L);
  if (!s) {
    const n = L.xs.length;
    s = {
      stamp: 0,
      seen: new Uint32Array(n),
      dist: new Float64Array(n),
      previous: new Int32Array(n),
      src: new Uint32Array(n),
      dst: new Uint32Array(n),
      heapCost: new Float64Array(1024),
      heapNode: new Int32Array(1024),
    };
    scratches.set(L, s);
  }
  s.stamp += 1;
  return s;
}

/** Routes share one ledger, so build one per drawn state, not per frame. */
export class HexRouter {
  private use = new Map<number, Map<string, number>>();
  private used: Uint8Array | null = null;
  readonly lattice: HexLattice;
  private otherPenalty: number;
  /**
   * The padding rings can lie under the toolbar, INDEX, inspector or legend on screen;
   * without closing them the cheapest way round ran under the toolbar.
   */
  private readonly blocked: Uint8Array | null;
  constructor(lattice: HexLattice, otherPenalty = 1.15, blocked: Uint8Array | null = null) {
    this.lattice = lattice;
    this.otherPenalty = otherPenalty;
    this.blocked = blocked;
  }

  private search(
    src: ReadonlySet<number>,
    dst: ReadonlySet<number>,
    bundle: string,
    /** When the target is unreachable, the reached node nearest this point. */
    toward?: { x: number; y: number },
  ): { path: number[]; stub: boolean } | null {
    const L = this.lattice;
    const { start, to, cost, edge, terminal } = csrOf(L);
    const s = scratchOf(L);
    const stamp = s.stamp;
    const { seen, dist, previous } = s;
    const inSrc = s.src;
    const inDst = s.dst;
    for (const i of dst) inDst[i] = stamp;
    for (const i of src) inSrc[i] = stamp;
    let heapCost = s.heapCost;
    let heapNode = s.heapNode;
    let size = 0;
    const push = (c: number, id: number) => {
      if (size === heapCost.length) {
        const nextCost = new Float64Array(size * 2);
        const nextNode = new Int32Array(size * 2);
        nextCost.set(heapCost);
        nextNode.set(heapNode);
        s.heapCost = heapCost = nextCost;
        s.heapNode = heapNode = nextNode;
      }
      let k = size;
      size += 1;
      heapCost[k] = c;
      heapNode[k] = id;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapCost[p]! <= heapCost[k]!) break;
        const pc = heapCost[p]!;
        heapCost[p] = heapCost[k]!;
        heapCost[k] = pc;
        const pn = heapNode[p]!;
        heapNode[p] = heapNode[k]!;
        heapNode[k] = pn;
        k = p;
      }
    };
    for (const i of src) {
      seen[i] = stamp;
      dist[i] = 0;
      previous[i] = -1;
      push(0, i);
    }
    const blocked = this.blocked;
    const used = this.used;
    const walk = (end: number) => {
      const path: number[] = [];
      for (let v = end; v !== -1; v = previous[v]!) path.push(v);
      return path.reverse();
    };
    let best = -1;
    let bestD = Infinity;
    while (size > 0) {
      const d = heapCost[0]!;
      const u = heapNode[0]!;
      size -= 1;
      if (size > 0) {
        heapCost[0] = heapCost[size]!;
        heapNode[0] = heapNode[size]!;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1;
          const r = l + 1;
          let m = k;
          if (l < size && heapCost[l]! < heapCost[m]!) m = l;
          if (r < size && heapCost[r]! < heapCost[m]!) m = r;
          if (m === k) break;
          const mc = heapCost[m]!;
          heapCost[m] = heapCost[k]!;
          heapCost[k] = mc;
          const mn = heapNode[m]!;
          heapNode[m] = heapNode[k]!;
          heapNode[k] = mn;
          k = m;
        }
      }
      if (d > dist[u]!) continue;
      if (inDst[u] === stamp) return { path: walk(u), stub: false };
      if (toward && !terminal[u]) {
        const h = Math.hypot(L.xs[u]! - toward.x, L.ys[u]! - toward.y);
        if (h < bestD) {
          bestD = h;
          best = u;
        }
      }
      for (let k = start[u]!, end = start[u + 1]!; k < end; k += 1) {
        const v = to[k]!;
        if (blocked && blocked[v]) continue;
        // A route never touches a tile it does not serve.
        if (terminal[v] && inDst[v] !== stamp && inSrc[v] !== stamp) continue;
        let m = 1;
        if (used && used[edge[k]!]) m = this.use.get(edge[k]!)!.has(bundle) ? 0.5 : this.otherPenalty;
        const nd = d + cost[k]! * m;
        if (seen[v] !== stamp || nd < dist[v]!) {
          seen[v] = stamp;
          dist[v] = nd;
          previous[v] = u;
          push(nd, v);
        }
      }
    }
    if (best === -1) return null;
    return { path: walk(best), stub: true };
  }

  private record(path: readonly number[], bundle: string) {
    const { start, to, edge } = csrOf(this.lattice);
    const used = (this.used ??= new Uint8Array(this.lattice.edgeFrom.length));
    for (let i = 0; i < path.length - 1; i += 1) {
      const a = path[i]!;
      const b = path[i + 1]!;
      let e = -1;
      for (let k = start[a]!, end = start[a + 1]!; k < end; k += 1) {
        if (to[k] === b) {
          e = edge[k]!;
          break;
        }
      }
      if (e === -1) continue;
      used[e] = 1;
      let m = this.use.get(e);
      if (!m) this.use.set(e, (m = new Map()));
      m.set(bundle, (m.get(bundle) ?? 0) + 1);
    }
  }

  private terminals(ids: Iterable<string>): Set<number> {
    const out = new Set<number>();
    for (const id of ids) for (const t of this.lattice.terminalsOf.get(id) ?? []) out.add(t);
    return out;
  }

  route(from: Iterable<string>, to: Iterable<string>, bundle: string): HexRoute | null {
    const fromIds = new Set(from);
    const toIds = new Set(to);
    const blocked = this.blocked;
    const L = this.lattice;
    const allDst = this.terminals(toIds);
    const dst = new Set([...allDst].filter((t) => !blocked?.[t]));
    // A seam two neighbours share is an arrival, never a departure, or the route has no length.
    const src = new Set([...this.terminals(fromIds)].filter((t) => !allDst.has(t) && !blocked?.[t]));
    if (!src.size || !allDst.size) return null;
    let tx = 0;
    let ty = 0;
    for (const t of allDst) {
      tx += L.xs[t]!;
      ty += L.ys[t]!;
    }
    const toward = { x: tx / allDst.size, y: ty / allDst.size };
    const found = this.search(src, dst, bundle, toward);
    if (!found || found.path.length < 2) return null;
    const { path, stub } = found;
    if (stub) {
      // A stub must end at least one cell radius nearer the target than it started.
      const start = path[0]!;
      const end = path.at(-1)!;
      const d0 = Math.hypot(L.xs[start]! - toward.x, L.ys[start]! - toward.y);
      const d1 = Math.hypot(L.xs[end]! - toward.x, L.ys[end]! - toward.y);
      if (path.length < 3 || d0 - d1 < 1) return null;
    }
    this.record(path, bundle);
    return {
      nodes: path,
      points: path.map((i) => ({ x: L.xs[i]!, y: L.ys[i]! })),
      sourceId: ownerAmong(L, path[0]!, fromIds),
      targetId: stub ? ([...toIds][0] ?? "") : ownerAmong(L, path.at(-1)!, toIds),
      ...(stub ? { stub: true } : {}),
    };
  }
}

export interface HexRouteJob<Role extends string = string> {
  from: readonly string[];
  to: readonly string[];
  bundle: string;
  role: Role;
}

export class HexRouteRun<Role extends string = string> {
  readonly routes: (HexRoute & { role: Role })[] = [];
  private next = 0;
  private readonly router: HexRouter;
  readonly jobs: readonly HexRouteJob<Role>[];
  constructor(
    lattice: HexLattice,
    jobs: readonly HexRouteJob<Role>[],
    otherPenalty: number,
    blocked: Uint8Array | null,
  ) {
    this.jobs = jobs;
    this.router = new HexRouter(lattice, otherPenalty, blocked);
  }

  get done(): boolean {
    return this.next >= this.jobs.length;
  }

  advance(deadline: number, clock: () => number = () => performance.now()): boolean {
    while (this.next < this.jobs.length) {
      const job = this.jobs[this.next]!;
      this.next += 1;
      const route = this.router.route(job.from, job.to, job.bundle);
      if (route) this.routes.push({ ...route, role: job.role });
      if (clock() >= deadline) break;
    }
    return this.done;
  }
}

export class HexFocusRoutes<Role extends string = string> {
  private focus: object | null = null;
  private blocked: Uint8Array | null = null;
  private run: HexRouteRun<Role> | null = null;
  private shown: readonly (HexRoute & { role: Role })[] = [];

  lay(
    lattice: HexLattice,
    focus: object,
    jobs: readonly HexRouteJob<Role>[],
    blocked: Uint8Array | null,
    otherPenalty: number,
    deadline: number,
    clock?: () => number,
  ): { routes: readonly (HexRoute & { role: Role })[]; pending: boolean } {
    if (jobs.length === 0) {
      this.clear();
      return { routes: this.shown, pending: false };
    }
    if (focus !== this.focus) {
      this.focus = focus;
      this.run = null;
      this.shown = [];
    }
    if (!this.run || this.run.jobs !== jobs || blocked !== this.blocked) {
      this.run = new HexRouteRun(lattice, jobs, otherPenalty, blocked);
      this.blocked = blocked;
    }
    if (!this.run.done) this.run.advance(deadline, clock);
    if (this.run.done) this.shown = this.run.routes;
    return { routes: this.shown, pending: !this.run.done };
  }

  clear(): void {
    this.focus = null;
    this.blocked = null;
    this.run = null;
    this.shown = [];
  }
}
