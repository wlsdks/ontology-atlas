/**
 * The vault agent. Its tools are the bundled MCP server's (`mcp-tool-executor`), which writes the
 * vault; Compile's page proposals still write only through `proposal-applier`.
 */
export { runTurn, startTurn } from './model/agent-loop';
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
export { agentToolsFrom, createMcpToolExecutor } from './model/agent-tools/mcp-tool-executor';
export type { McpTool } from './model/agent-tools/mcp-tool-executor';
/* Compile's public surface is deliberately small. */
export { opensLocally, selectLocalCompileTargets, useLocalCompile } from './model/compile/use-local-compile';
export type { LocalCompileSession } from './model/compile/use-local-compile';
export type { CompileCardRow } from './model/compile/compile-consent-card';
export { PARSER_SOURCE_FORMATS } from './model/compile/source-text';
export { resolveProviderAdapter } from './model/providers';
export { AGENT_ROUND_CAP, CONSTRUCTION_ROUND_CAP } from './model/agent-turn';
export type {
  AgentEvent,
  AgentToolApproval,
  AgentTurn,
  CitedParagraph,
  ScreenContextSnapshot,
  ToolCallRecord,
} from './model/agent-turn';
export { buildBusinessFlowRequest } from "./model/business-flow-request";
