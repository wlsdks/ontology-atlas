/**
 * The repository's agent-file inventory, shared by the docs sidebar and the Harness tab. Exports only
 * what other slices consume (`pnpm knip`).
 */
export {
  analyzeAgentFiles,
  buildAgentFilesUiModel,
  manifestIncludesRepoRoot,
  mcpServerNames,
  selectAgentFileDocs,
  AGENT_TOOL_LABELS,
  WEB_SCAN_ANALYZE_OPTIONS,
  type AgentFileEntry,
  type AgentFilesAnalysis,
  type AgentFilesUiModel,
  type AgentTool,
} from './model/agent-files';
export {
  harnessReportOf,
  isPairDrift,
  leavesGuidesOut,
  type HarnessReport,
  type HarnessScanProgress,
  type HookConfigFacts,
  type ScopeDeclaration,
} from './model/harness-report';
export { CODEX_PROJECT_DOC_CAP_BYTES } from './model/agent-files';
export { hookEventStep, hookScriptPath, refusesWithoutScript, type HookEventStep } from './model/hook-wiring';
export { harnessReadClass, type HarnessReadClass } from './model/harness-read-scope';
export { guideCitation } from './model/guide-citations';
