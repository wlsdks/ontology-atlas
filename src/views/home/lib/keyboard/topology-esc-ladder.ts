export interface TopologyEscLadderInput {
  /** The talk beside the map, which stands open from the start: a press inside it is its own, and one on the map undoes the map's states first. */
  workbenchOpen?: boolean;
  /** Leaving a realm outranks what is chosen inside it, since it changes the whole view. */
  realmActive?: boolean;
  selectedEdgeActive?: boolean;
  selectedRelationActive: boolean;
  /** A path view, its second end chosen or not: leaving it gives back what was chosen before it. */
  pathActive?: boolean;
  /** A chosen concept and its panel are one state: one press lets both go, in every view. */
  hasSelection: boolean;
  hasLocalGraphRoot: boolean;
}

export type TopologyEscLadderAction =
  | "close-workbench"
  | "close-realm"
  | "close-edge-popover"
  | "close-relation-lens"
  | "close-path"
  | "deselect"
  | "pop-local-graph"
  | "none";

/**
 * What one Escape undoes on the map itself: realm, edge popover, relation lens, path view,
 * the chosen concept with its panel, local-graph pop, the talk beside it, nothing. A menu, sheet, dialog or form open over the map is
 * never here; it answers first (`escape-layers.ts`).
 */
export function resolveTopologyEscLadderAction(
  input: TopologyEscLadderInput,
): TopologyEscLadderAction {
  if (input.realmActive) return "close-realm";
  if (input.selectedEdgeActive) return "close-edge-popover";
  if (input.selectedRelationActive) return "close-relation-lens";
  if (input.pathActive) return "close-path";
  if (input.hasSelection) return "deselect";
  if (input.hasLocalGraphRoot) return "pop-local-graph";
  if (input.workbenchOpen) return "close-workbench";
  return "none";
}
