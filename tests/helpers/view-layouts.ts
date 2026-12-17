import { encodeHexLayoutRequest, decodeHexLayoutReply, type HexPlacementRecord } from "../../src/shared/lib/open-vault/view-layout/hex-layout-wire";
import { numberRequest, type EncodedRequest } from "../../src/shared/lib/open-vault/view-layout/graph-wire";
import { decodeTreeLayoutReply, encodeTreeLayoutRequest } from "../../src/shared/lib/open-vault/view-layout/tree-layout-wire";
import { readHexBoard } from "../../src/widgets/ontology-map/model/board/hex-board-answer";
import type { HexBoard } from "../../src/widgets/ontology-map/model/board/hex-board-shapes";
import type { TreeInputEdge, TreeInputNode } from "../../src/widgets/ontology-map/model/containment-tree";
import { readTree } from "../../src/widgets/ontology-map/model/tree-view/tree-answer";
import type { TreeLayout } from "../../src/widgets/ontology-map/model/tree-view/tree-shapes";

import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";

/** The room's shape where a test names none: 1.35 wide for 1 high. */
const ROOM_ASPECT = 1.35;

function answered(request: EncodedRequest): Uint8Array {
  numberRequest(request, 1);
  return askLayoutProgramSync(request.bytes);
}

/** The hex board and its lattice as the app's Rust code lays them out, for a test that draws or routes over one. */
export function layOutHexBoard(
  nodes: readonly TreeInputNode[],
  edges: readonly TreeInputEdge[],
  { kept = null, aspect = ROOM_ASPECT }: { kept?: HexPlacementRecord | null; aspect?: number } = {},
): HexBoard {
  const request = encodeHexLayoutRequest({ graph: { concepts: nodes, relations: edges }, aspect, kept });
  return readHexBoard(nodes, decodeHexLayoutReply(answered(request), request.ids));
}

/** The tree as the app's Rust code lays it out. */
export function layOutTree(nodes: readonly TreeInputNode[], edges: readonly TreeInputEdge[]): TreeLayout {
  return readTree(nodes, decodeTreeLayoutReply(answered(encodeTreeLayoutRequest({ concepts: nodes, relations: edges }))));
}
