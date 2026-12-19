/**
 * The vault agent. The app runs both its turns, the panel's and Compile's; the panel's tools are
 * the bundled MCP server's, which write the vault, and Compile's page proposals write only through
 * `proposal-applier`.
 */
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
export type { LocalCompileFailure, LocalCompileSession } from './model/compile/use-local-compile';
export type { CompileCardRow } from './model/compile/compile-consent-card';
export { PARSER_SOURCE_FORMATS } from './model/compile/compile-turn-protocol';
export { AGENT_ROUND_CAP } from '@/shared/lib/llm-connection/agent-turn-protocol';
export type { CitedParagraph } from '@/shared/lib/llm-connection/agent-turn-protocol';
export { CONSTRUCTION_ROUND_CAP, startTurn } from './model/turn-view';
export { wikiLinksOutsideCode } from './model/wiki-links';
export type {
  AgentEvent,
  AgentToolApproval,
  AgentTurn,
  ScreenContextSnapshot,
  WaitingToolCall,
} from './model/turn-view';
export { buildBusinessFlowRequest } from "./model/business-flow-request";
