export type {
  OntologyTreeNode,
  OntologyTreeBuildResult,
  DomainCensusRow,
} from "./ontology-tree-node";
export {
  filterTreeByMatches,
  countMatchedTreeNodes,
  filterTreeByNodeIds,
  filterTreeExcludeKind,
} from "./filter-tree";
export { isContainmentRelation } from "./relations";
export { formatAgentPostChangeSyncPacket } from "./agent-readiness";
export {
  DOGFOOD_MCP_WALK_COMMAND,
  DOGFOOD_MCP_WALK_CHECK_COUNT,
} from "./agent-readiness";
export {
  keepChangeBaseline,
  renewFirstForms,
  restorePersistedBaseline,
  getChangeBaseline,
  setChangeBaselineScope,
  useChangeBaseline,
  shouldAutoMarkBaseline,
} from "./changes/change-baseline-store";
export type { AdaptiveRecentChangesResult } from "./changes/recent-changes";
export {
  RECENT_CHANGES_DEFAULT_WINDOW_DAYS,
  computeAdaptiveRecentChanges,
  computeRecentChanges,
  isGraphDrawnKind,
  isWithinRecentWindow,
  selectRecentVaultDocs,
} from "./changes/recent-changes";
