/**
 * What no Flat layout draws, asked of Rust: an open branch, and the rings of a map without a domain
 * (`src-tauri/crates/map-layout/src/radial`).
 */
import { codedFailure } from "@/shared/lib/failures/failure-code";
import { decodeRingsReply, writeMapRingsPart, type LayoutPlace, type RingSettings } from "@/shared/lib/open-vault/view-layout/branch-layout-wire";
import type { MapGraph } from "@/shared/lib/open-vault/view-layout/map-graph";
import { sendAboutMap } from "@/shared/lib/open-vault/view-layout/map-model-client";
import { BRANCH_VIEW, conceptPlaces, writeMapRequest, type ViewPart } from "@/shared/lib/open-vault/view-layout/map-wire";
import { DEFAULT_EXPAND, type ExpandStructure } from "@/shared/lib/preferences/expand-preferences";

import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { DENSITY_GATE_THRESHOLD } from "./density-gate";

export type LayoutNodeKind = "project" | "domain" | "capability" | "element";

export interface LayoutGraphNode {
  id: string;
  kind: LayoutNodeKind;
  parentId: string | null;
}

/**
 * Carries one request about `graph`, or the concepts `only` names, and gives the reply's bytes: Rust
 * in the app, the program beside the tests, which answers at once.
 */
export type RadialLayoutSource = (
  graph: MapGraph,
  only: readonly string[] | null,
  part: (places: ReadonlyMap<string, number>) => ViewPart,
) => Promise<Uint8Array> | Uint8Array;

/** The request as it is sent about `graph` where `held` says it is. O(concepts + relations) while the folder is read, O(part) after. */
export function writeRadialRequest(...[graph, only, part, held]: [...Parameters<RadialLayoutSource>, Parameters<typeof writeMapRequest>[2]]): Uint8Array<ArrayBuffer> {
  const places = conceptPlaces(graph.nodes);
  return writeMapRequest(BRANCH_VIEW, graph, held, only && only.flatMap((id) => places.get(id) ?? []), part(places));
}

/** Rejects with Rust's code, or `outdated` once the folder draws other concepts. */
export const askRustForRadialLayout: RadialLayoutSource = (graph, only, part) =>
  sendAboutMap(graph, (held) => writeRadialRequest(graph, only, part, held));

/** `read` over a reply, its refusal coded as a layout's is. */
export function readRadialReply<Reply>(bytes: Uint8Array, read: (bytes: Uint8Array) => Reply): Reply {
  try {
    return read(bytes);
  } catch (error) {
    throw codedFailure("layout-malformed", error instanceof Error ? error.message : null);
  }
}

/** The rings a map draws and what folds on them: a parent is a crowd here where the density gate folds it. */
export function ringSettings(tokens: OntologyMapTokens, structure: ExpandStructure = DEFAULT_EXPAND.structure): RingSettings {
  return {
    rings: { domain: tokens.layoutRingDomain, capability: tokens.layoutRingCapability, element: tokens.layoutRingElement },
    radii: { project: tokens.radiusProject, domain: tokens.radiusDomain, capability: tokens.radiusCapability, element: tokens.radiusElement },
    fanMost: DENSITY_GATE_THRESHOLD,
    structure,
  };
}

/**
 * Asks for a map's concepts on rings by kind, `shown` naming those no chip folds. The places come in
 * the graph's order. With `foldsOpen` what a chip folds stands clear of the rest too, so opening it moves nothing.
 */
export function askMapRings(
  source: RadialLayoutSource,
  graph: MapGraph,
  concepts: readonly LayoutGraphNode[],
  shown: ReadonlySet<string>,
  foldsOpen: boolean,
  settings: RingSettings,
): Promise<LayoutPlace[]> | LayoutPlace[] {
  const listed = concepts.map(({ id, parentId }) => ({ parent: parentId, folded: !shown.has(id) }));
  const read = (bytes: Uint8Array) => readRadialReply(bytes, decodeRingsReply);
  const answer = source(graph, null, (places) => writeMapRingsPart(places, { ...settings, foldsOpen, concepts: listed }));
  return answer instanceof Promise ? answer.then(read) : read(answer);
}
