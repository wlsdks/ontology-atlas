export interface TopologyRenderStateInput {
  dataReady: boolean;
  totalNodes: number;
}

export interface TopologyRenderState {
  showImmediateEmptyState: boolean;
  renderCanvas: boolean;
}

export type TopologyOverlayState =
  | { kind: "none" }
  | { kind: "filter-empty" }
  | { kind: "filter-sparse" }
  | { kind: "structural-empty"; emptyReason: "no-projects" };

export interface TopologyOverlayStateInput extends TopologyRenderStateInput {
  visibleNodes: number | null;
  filtersActive: boolean;
}

/** One concept is already the person's map, related to others or not; only a folder without any is empty. */
export function resolveTopologyRenderState({
  dataReady,
  totalNodes,
}: TopologyRenderStateInput): TopologyRenderState {
  const empty = dataReady && totalNodes <= 0;
  return { showImmediateEmptyState: empty, renderCanvas: !empty };
}

export function resolveTopologyOverlayState({
  dataReady,
  totalNodes,
  visibleNodes,
  filtersActive,
}: TopologyOverlayStateInput): TopologyOverlayState {
  if (!dataReady) return { kind: "none" };

  if (totalNodes <= 0) {
    return { kind: "structural-empty", emptyReason: "no-projects" };
  }

  if (!filtersActive || visibleNodes === null || visibleNodes > 1) return { kind: "none" };

  return { kind: visibleNodes === 0 ? "filter-empty" : "filter-sparse" };
}
