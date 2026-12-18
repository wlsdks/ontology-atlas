import { decodeHexLayoutReply, writeHexSettings, type HexPlacementRecord } from "../../src/shared/lib/open-vault/view-layout/hex-layout-wire";
import type { MapConcept, MapRelation } from "../../src/shared/lib/open-vault/view-layout/map-graph";
import { conceptPlaces, HEX_VIEW, numberRequest, writeMapRequest } from "../../src/shared/lib/open-vault/view-layout/map-wire";
import { readHexBoard } from "../../src/widgets/ontology-map/model/board/hex-board-answer";
import type { HexBoard } from "../../src/widgets/ontology-map/model/board/hex-board-shapes";

import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";

/** The room's shape where a test names none: 1.35 wide for 1 high. */
const ROOM_ASPECT = 1.35;

/** The hex board and its lattice as the app's Rust code lays them out, for a test that draws or routes over one. */
export function layOutHexBoard(
  nodes: readonly MapConcept[],
  edges: readonly MapRelation[],
  { kept = null, aspect = ROOM_ASPECT }: { kept?: HexPlacementRecord | null; aspect?: number } = {},
): HexBoard {
  const part = writeHexSettings(conceptPlaces(nodes), { aspect, kept });
  const request = writeMapRequest(HEX_VIEW, { nodes, edges }, null, null, part);
  numberRequest(request, 1);
  return readHexBoard(nodes, decodeHexLayoutReply(askLayoutProgramSync(request), [...nodes.map((node) => node.id), ...part.beside]));
}
