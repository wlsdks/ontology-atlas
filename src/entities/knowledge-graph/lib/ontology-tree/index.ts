export type {
  OntologyTreeNode,
  OntologyTreeBuildResult,
  DomainCensusRow,
} from "./ontology-tree-node";
export {
  buildOntologyReachability,
  computeOntologyDependents,
  IMPACT_RELATION_TYPES,
} from "./reachability";
export {
  filterTreeByMatches,
  countMatchedTreeNodes,
  filterTreeByNodeIds,
  filterTreeExcludeKind,
} from "./filter-tree";
export { isContainmentRelation } from "./relations";
export {
  buildContainmentParents,
  nearestDomainId,
} from "./graph-structure";
export { formatAgentPostChangeSyncPacket } from "./agent-readiness";
export {
  DOGFOOD_MCP_WALK_COMMAND,
  DOGFOOD_MCP_WALK_CHECK_COUNT,
} from "./agent-readiness";
export type { OntologyChangeset } from "./changes/ontology-changeset";
export { computeOntologyChangeset, prepareGraphSignatures } from "./changes/ontology-changeset";
export {
  markChangeBaseline,
  restorePersistedBaseline,
  getChangeBaseline,
  setChangeBaselineScope,
  useChangeBaseline,
  shouldAutoMarkBaseline,
} from "./changes/change-baseline-store";
export {
  isWithinRecentWindow,
  selectRecentVaultDocs,
} from "./changes/recent-changes";
