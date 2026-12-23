export { GrayAreaInspector } from './ui/GrayAreaInspector';
export type { GrayAreaSelection } from './model/check/use-gray-area-check';
export { forgetGrayArea } from './model/check/forget';
export type { GrayAreaAgent, GrayAreaRun } from './model/investigation/run';
export type { GrayAreaCandidate } from './model/candidates';
export { buildGrayAreaCandidates, findingKey } from './model/candidates';
export { buildGrayAreaInvestigation } from './model/investigation';
export { parseInvestigationPacket } from './model/investigation-record';
export { useInvestigationHistory } from './model/investigation/use-investigation-history';
