import type { MapConcept, MapRelation } from "../../src/shared/lib/open-vault/view-layout/map-graph";
import { conceptPlaces, NEURAL_VIEW, numberRequest, writeMapRequest } from "../../src/shared/lib/open-vault/view-layout/map-wire";
import { decodeNeuralLayoutReply, writeNeuralSettings } from "../../src/shared/lib/open-vault/view-layout/neural-layout-wire";
import { readNeuralCloud, type NeuralCloud } from "../../src/widgets/ontology-map/model/dome-view/neural-cloud";

import { askLayoutOnce } from "./remembered-layout";

/** Neural's cloud as the app's Rust code lays it out, at once. One program run each, so share it. */
export function layOutNeuralCloud(nodes: readonly MapConcept[], edges: readonly MapRelation[]): NeuralCloud {
  const request = writeMapRequest(NEURAL_VIEW, { nodes, edges }, null, null, writeNeuralSettings(conceptPlaces(nodes)));
  numberRequest(request, 1);
  return readNeuralCloud(nodes, decodeNeuralLayoutReply(askLayoutOnce(request), nodes.map((node) => node.id)));
}
