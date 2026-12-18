import { answeredMapModel } from "../../src/shared/lib/open-vault/view-layout/map-model-client";
import type { MapConcept, MapRelation } from "../../src/shared/lib/open-vault/view-layout/map-graph";
import { conceptPlaces, MODEL_VIEW, numberRequest, writeMapRequest } from "../../src/shared/lib/open-vault/view-layout/map-wire";
import type { DialModel } from "../../src/widgets/ontology-map/dial/dial-shapes";
import { dialModelOf } from "../../src/widgets/ontology-map/model/map-model";

import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";

/**
 * The model the app's Rust code makes of a graph, or of the concepts `only` names, at once: what a
 * test draws, opens or reads from. One program run each, so build one per graph and share it.
 */
export function mapModelOf(nodes: readonly MapConcept[], edges: readonly MapRelation[], only: readonly string[] | null = null): DialModel {
  const graph = { nodes, edges };
  const places = conceptPlaces(nodes);
  const request = writeMapRequest(MODEL_VIEW, graph, null, only && only.flatMap((id) => places.get(id) ?? []), null);
  numberRequest(request, 1);
  return dialModelOf(answeredMapModel(graph, places, askLayoutProgramSync(request)), only);
}
