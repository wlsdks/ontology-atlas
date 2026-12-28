export type {
  KnowledgeGraphNode,
  KnowledgeGraphEdge,
  KnowledgeProjectInsight,
} from "./model";
export { useRelationVocabulary } from "./model";
export {
  topologyMeaningEditorNodeAddress,
  topologyMeaningEditorEdgeAddress,
  topologyMeaningCreateAddress,
  BUSINESS_FLOW_ASK_VALUE,
  ontologyNodeAddress,
  edgeAuthoredByFromNode,
  meaningEditRelationForEdgeType,
  parseOntologyMeaningEditParam,
  ONTOLOGY_DEEPLINK_ASK_KEY,
  buildTopologyReturnMarker,
  topologyReturnAddress,
  parseTopologyReturnMarker,
  resolveOntologyBuilderNodeSlug,
  resolveOntologyBuilderNodeSlugFromGraphId,
} from "./lib/ontology-node-address";
export type { MeaningEditRelation } from "./lib/ontology-node-address";
export { PROMOTION_MIN_FAN_IN } from "./lib/ontology-health-signals";
export { classifyRelationQuality } from "./lib/relation-quality";
export type { RelationQuality, RelationQualityBreakdown } from "./lib/relation-quality";
export { translateOntologyDeeplinkToTopologyParam } from "./lib/translate-ontology-deeplink";
export {
  buildOntologyChangeSet,
  type OntologyChangeItem,
  type OntologyChangeSet,
} from "./lib/ontology-change-set";
export {
  buildMeaningDiff,
  buildProposalBinding,
  type MeaningDiffItem,
} from "./lib/task-meaning-review";
export {
  eligibleRelationTargets,
  IMPACT_EDIT_RELATIONS,
  RELATION_EDGE_TYPE,
  relationsAllowedFor,
} from "./lib/meaning-edit-relations";
export { deriveCodeLocations } from "./lib/code-locations";
export { buildChatNodeIndex } from "./lib/chat-node-index";
export { resolveNodeDocument } from "./lib/node-document";
export {
  resolveNodeAgentTarget,
  stripVaultSlugPrefix,
} from "./lib/node-agent-target";
export type { ConceptGaps } from "./model/concept-gaps";
export {
  domainAround,
  holderByConcept,
  isContainmentRelation,
  getChangeBaseline,
  keepChangeBaseline,
  renewFirstForms,
  restorePersistedBaseline,
  setChangeBaselineScope,
  shouldAutoMarkBaseline,
  filterTreeExcludeKind,
  useChangeBaseline,
  formatAgentPostChangeSyncPacket,
  filterTreeByNodeIds,
  filterTreeByMatches,
  countMatchedTreeNodes,
  heldCount,
} from "./lib/ontology-tree";
export type {
  OntologyTreeNode,
  DomainCensusRow,
  OntologyTreeBuildResult,
} from "./lib/ontology-tree";
export { isProjectConcept, projectChangedAtMs } from "./lib/project-concepts";
export { isCanonicalConcept, isGraphDrawnKind, isMapConcept } from "./lib/ontology-tree/drawn-kinds";
export { buildConnections, groupConnectionsByRole } from "./lib/ontology-tree/connections";
export type { ConnectionSourceEdge, ConnectionSourceNode, DatasheetConnection } from "./lib/ontology-tree/connections";
export { isDirectionalRelation } from "./lib/ontology-tree/relations";
