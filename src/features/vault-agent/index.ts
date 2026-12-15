/**
 * The vault agent. The app runs the panel's turn and its tools, the bundled MCP server's, which
 * write the vault; Compile's page proposals still write only through `proposal-applier`.
 */
export { startTurn } from './model/agent-loop';
export {
  buildFirstWords,
  nodeIntent,
  screenIntentFor,
  sentenceForIntent,
} from './model/first-words';
export type {
  FirstWordsChip,
  FirstWordsLabels,
  MovedEvidence,
  FirstWordsNodeIntentKind,
} from './model/first-words';
export { buildSystemPrompt } from './model/system-prompt';
export { formatScreenContextBlock } from './model/screen-context';
/* Compile's public surface is deliberately small. */
export { opensLocally, selectLocalCompileTargets, useLocalCompile } from './model/compile/use-local-compile';
export type { LocalCompileSession } from './model/compile/use-local-compile';
export type { CompileCardRow } from './model/compile/compile-consent-card';
export { PARSER_SOURCE_FORMATS } from './model/compile/source-text';
export { AGENT_ROUND_CAP, CONSTRUCTION_ROUND_CAP } from './model/agent-turn';
export { wikiLinksOutsideCode, type WikiLink } from './model/citation';
export type {
  AgentEvent,
  AgentToolApproval,
  AgentTurn,
  CitedParagraph,
  ScreenContextSnapshot,
  ToolCallRecord,
  WaitingToolCall,
} from './model/agent-turn';
export { buildBusinessFlowRequest } from "./model/business-flow-request";
