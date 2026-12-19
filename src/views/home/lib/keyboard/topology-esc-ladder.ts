export interface TopologyEscLadderInput {
  /** The review may be open before its animated surface can take keyboard focus. */
  workbenchOpen?: boolean;
  /** Leaving a realm outranks what is chosen inside it, since it changes the whole view. */
  realmActive?: boolean;
  selectedEdgeActive?: boolean;
  selectedRelationActive: boolean;
  hasSelection: boolean;
  /**
   * Escape#1 closes only the popover and keeps ego focus; Escape#2 then deselects.
   * False for a selected project, a dismissed popover or the Flat map, which deselect in one press.
   */
  nodePopoverOpen: boolean;
  hasLocalGraphRoot: boolean;
}

export type TopologyEscLadderAction =
  | "close-workbench"
  | "close-realm"
  | "close-edge-popover"
  | "close-relation-lens"
  | "close-node-popover"
  | "deselect"
  | "pop-local-graph"
  | "none";

/**
 * What one Escape undoes on the map itself: workbench, realm, edge popover, relation lens, node
 * popover, deselect, local-graph pop, nothing. A menu, sheet, dialog or form open over the map is
 * never here; it answers first (`escape-layers.ts`).
 */
export function resolveTopologyEscLadderAction(
  input: TopologyEscLadderInput,
): TopologyEscLadderAction {
  // Match the review's local Escape handler while focus is still on its opener.
  if (input.workbenchOpen) return "close-workbench";
  if (input.realmActive) return "close-realm";
  if (input.selectedEdgeActive) return "close-edge-popover";
  if (input.selectedRelationActive) return "close-relation-lens";
  if (input.hasSelection && input.nodePopoverOpen) return "close-node-popover";
  if (input.hasSelection) return "deselect";
  if (input.hasLocalGraphRoot) return "pop-local-graph";
  return "none";
}
