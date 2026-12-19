/**
 * The graph a map request is about, and where Rust finds it: in the folder the app holds, or, while
 * that folder is still being read, in the request. One function in Rust makes the model of either
 * (`src-tauri/crates/map-model`), so the picture does not change when the last file is read.
 */

export type MapConceptKind = 'project' | 'domain' | 'capability' | 'element';

export interface MapConcept {
  id: string;
  label: string;
  kind: MapConceptKind;
}

export interface MapRelation {
  source: string;
  target: string;
  relationType: string;
  /** A containment whose concept another one holds (`listedOnly` of a relation row). */
  listedOnly?: true;
}

/** The concepts and relations a map draws, in the folder's order: a request names a concept by its place. */
export interface MapGraph {
  nodes: readonly MapConcept[];
  edges: readonly MapRelation[];
}

/** The folder Rust holds, as the page knows it, and the language its concepts are named in. */
export interface HeldMapGraph {
  openId: number;
  revision: number;
  language: string;
}

const heldByNodes = new WeakMap<MapGraph['nodes'], HeldMapGraph>();
/** The folder as it was last named, whichever list drew it. */
let newest: HeldMapGraph | null = null;
/** Requests refused at an older revision, each told whenever the page names a graph. */
const waiting = new Set<() => void>();

function sameHeld(a: HeldMapGraph | null, b: HeldMapGraph): boolean {
  return a?.openId === b.openId && a.revision === b.revision && a.language === b.language;
}

/**
 * Says that `nodes` are what the folder draws at `held`, so a request about them names the folder
 * instead of carrying it. A save that changes nothing drawn keeps the list and names it again at the
 * new revision. Called as the list is made, before any view asks about it. O(requests waiting),
 * which is none or one.
 */
export function holdMapGraph(nodes: MapGraph['nodes'], held: HeldMapGraph): void {
  if (sameHeld(heldMapGraph(nodes), held)) return;
  heldByNodes.set(nodes, held);
  newest = held;
  for (const told of waiting) told();
}

export function heldMapGraph(nodes: MapGraph['nodes']): HeldMapGraph | null {
  return heldByNodes.get(nodes) ?? null;
}

/**
 * Resolves with whether the page names `nodes` at another revision than `refused`: `true` at once
 * when it already has, `false` once another list drew a newer revision and this one was not named
 * with it, or after `waitMs`.
 */
export function renamedMapGraph(nodes: MapGraph['nodes'], refused: HeldMapGraph, waitMs: number): Promise<boolean> {
  const renamed = () => !sameHeld(heldMapGraph(nodes), refused);
  if (renamed()) return Promise.resolve(true);
  if (newest && !sameHeld(newest, refused)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const settle = () => {
      clearTimeout(deadline);
      waiting.delete(told);
      resolve(renamed());
    };
    // One render can name two lists of one folder: the list that kept its objects comes second.
    const told = () => setTimeout(settle, 0);
    const deadline = setTimeout(settle, waitMs);
    waiting.add(told);
  });
}
