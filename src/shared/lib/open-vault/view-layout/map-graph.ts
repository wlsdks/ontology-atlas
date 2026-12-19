/**
 * The graph a map request is about, and where Rust finds it: in the folder the app holds, or, while
 * that folder is still being read, in the request. One function in Rust makes the model of either
 * (`src-tauri/crates/map-model`), so the picture does not change when the last file is read.
 */

import { deadline } from '@/shared/lib/scheduling/delays';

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
/** A request refused at an older revision: told whenever the page names a graph, and when a commit has named them all. */
interface Waiting {
  named(): void;
  committed(): void;
}
const waiting = new Set<Waiting>();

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
  for (const request of [...waiting]) request.named();
}

/**
 * The page calls this once a commit has named every list it draws. One render can name two lists of
 * one folder, the list that kept its objects second, so a request whose list was not renamed is
 * given up only here, never at the first naming.
 */
export function mapGraphsNamed(): void {
  for (const request of [...waiting]) request.committed();
}

export function heldMapGraph(nodes: MapGraph['nodes']): HeldMapGraph | null {
  return heldByNodes.get(nodes) ?? null;
}

/**
 * Resolves with whether the page names `nodes` at another revision than `refused`: `true` as soon
 * as it has, `false` once a commit drew a newer revision without naming this list, or after `waitMs`.
 */
export function renamedMapGraph(nodes: MapGraph['nodes'], refused: HeldMapGraph, waitMs: number): Promise<boolean> {
  const renamed = () => !sameHeld(heldMapGraph(nodes), refused);
  if (renamed()) return Promise.resolve(true);
  if (newest && !sameHeld(newest, refused)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const settle = () => {
      giveUp();
      waiting.delete(request);
      resolve(renamed());
    };
    const request: Waiting = {
      named: () => { if (renamed()) settle(); },
      committed: () => { if (newest && !sameHeld(newest, refused)) settle(); },
    };
    const giveUp = deadline(settle, waitMs);
    waiting.add(request);
  });
}
