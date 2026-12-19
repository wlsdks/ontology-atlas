import { decodeDialReply, writeDialPart, type LayoutPlace, type RingSettings } from "../../src/shared/lib/open-vault/view-layout/branch-layout-wire";
import { numberRequest } from "../../src/shared/lib/open-vault/view-layout/map-wire";
import { branchScene } from "../../src/widgets/ontology-map/dial/branches/layout";
import type { DialModel, DialScene, DialTokens } from "../../src/widgets/ontology-map/dial/dial-shapes";
import { askMapRings, writeRadialRequest, type LayoutGraphNode, type RadialLayoutSource } from "../../src/widgets/ontology-map/model/layout/layout";

import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";

/** An open branch and the rings of a map without a domain, from the app's Rust code, at once. */
export const radialLayoutOf: RadialLayoutSource = (graph, only, part) => {
  const request = writeRadialRequest(graph, only, part, null);
  numberRequest(request, 1);
  return askLayoutProgramSync(request);
};

/** The dial of what `model` is made of, as the map draws a branch that holds it. */
export function branchDialOf(model: DialModel, tokens: Pick<DialTokens, "pitch" | "orphanPitch" | "spiralC" | "spiralK0">): DialScene {
  const { graph } = model.about;
  const reply = radialLayoutOf(graph, model.only, () => writeDialPart(tokens)) as Uint8Array;
  return branchScene(decodeDialReply(reply, graph.nodes.map((node) => node.id)), model, tokens);
}

/** Where a map without a domain stands `concepts`, those `shown` leaves out being folded behind a chip a person can open. */
export function mapRingsOf(
  concepts: readonly LayoutGraphNode[],
  settings: RingSettings,
  shown: ReadonlySet<string> = new Set(concepts.map(({ id }) => id)),
  foldsOpen = true,
): Map<string, LayoutPlace> {
  const graph = { nodes: concepts.map(({ id, kind }) => ({ id, label: "", kind })), edges: [] };
  const places = askMapRings(radialLayoutOf, graph, concepts, shown, foldsOpen, settings) as LayoutPlace[];
  return new Map(concepts.map(({ id }, at) => [id, places[at]!]));
}
