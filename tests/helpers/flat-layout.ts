import { decodeFlatLayoutReply, writeFlatSettings, type FlatLayoutReply } from "../../src/shared/lib/open-vault/flat-layout-wire";
import type { FlatLayoutRequest } from "../../src/shared/lib/open-vault/flat-layout-client";
import { FLAT_VIEW, numberRequest, writeMapRequest } from "../../src/shared/lib/open-vault/view-layout/map-wire";
import type { DialModel } from "../../src/widgets/ontology-map/dial/dial-shapes";
import type { FittedLayout, FlatGraphFrame, FlatGraphLayoutTokens, RememberedPins } from "../../src/widgets/ontology-map/flat-graph/flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "../../src/widgets/ontology-map/flat-graph/flat-layout-request";

import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";

/** The bytes a Flat request is sent as with its graph inside, and the ids its reply is read against. */
export function writeFlatRequest({ about: { graph, places }, only, ...settings }: FlatLayoutRequest): { bytes: Uint8Array; ids: readonly string[] } {
  const part = writeFlatSettings(places, settings);
  const bytes = writeMapRequest(FLAT_VIEW, graph, null, only && only.flatMap((id) => places.get(id) ?? []), part);
  numberRequest(bytes, 1);
  return { bytes, ids: [...graph.nodes.map((node) => node.id), ...part.beside] };
}

/** The app's Rust answer to a Flat request, at once, through `site-data layout`. */
export function askFlatLayout(request: FlatLayoutRequest): FlatLayoutReply {
  const { bytes, ids } = writeFlatRequest(request);
  return decodeFlatLayoutReply(askLayoutProgramSync(bytes), ids);
}

/** The Flat layout the map draws of `model`, from the app's Rust code. */
export function layOutFlatGraph(model: DialModel, tokens: FlatGraphLayoutTokens, pins: RememberedPins | null = null, frame: FlatGraphFrame | null = null): FittedLayout {
  return fromFlatLayoutReply(askFlatLayout(toFlatLayoutRequest(model, tokens, pins, frame)), model);
}
