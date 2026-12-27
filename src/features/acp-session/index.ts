export { deriveAcpTurnActivity, deriveAcpTurnToolActivity } from "./model/tool-calls/acp-turn-activity";
export type { AcpTurnActivity, AcpTurnToolActivity } from "./model/tool-calls/acp-turn-activity";
export { isGuardedRuntime, runtimeOwnsWriteGate } from "./model/runtime-wiring/runtime-gate";
export { projectRootForVault, vaultMcpServers, vaultSelfReadSlot, VAULT_MCP_SERVER_NAME } from "./model/runtime-wiring/vault-mcp-server";
export { connectorAcpServers } from "./model/runtime-wiring/connector-servers";
export { vaultChatSuggestions, type ChatSuggestionSourceState } from "./model/chat-suggestions/vault-chat-suggestions";
export type { ChatSuggestion } from "./model/chat-suggestions/chat-suggestions";
export { isPressableSuggestion, isSendableSuggestion, nextStepsBesideCodeToMap, readsOnly, subjectSuggestions } from "./model/chat-suggestions/chat-suggestions";
export { useAcpSession } from "./model/use-acp-session";
export type { HeldSession, StaysFor, UseAcpSessionOptions, UseSession } from "./model/held-session";
export { useTalkSession } from './model/talk/use-talk-session';
export { talkProgramOf } from './model/talk/program-of-talk';
export { pageTalkWire } from './model/talk/page-talk-wire';
export type { TalkWire } from './model/talk/talk-contract';
export type { SessionTalk } from './model/talk/session-talk';
export { isFirstQuestion } from './model/talk/standing-of-talk';
export { runQuietTurn } from "./model/quiet-turn/run-quiet-turn";
export { runQuietTalk } from "./model/quiet-turn/run-quiet-talk";
export { runRoundTalk } from "./model/talk/run-round-talk";
export type { RoundCall, RoundChanges } from "./model/talk/run-round-talk";
export type { QuietTurnEnd, QuietTurnReports, QuietTurnRequest } from "./model/quiet-turn/run-quiet-talk";
export { canTakeQuietTurn } from "./model/quiet-turn/quiet-session";
export type { InvestigationSendGuard } from './model/investigation/guard';
export type { AcpEvent } from "./model/conversation/acp-events";
export type { AcpAutoDecision, PendingPermission } from "./model/permissions/ask-permission";
export { howLastTurnEnded, lastTurnEndedEarly, turnIdOf } from "./model/turns/ended-early";
export { isWorkRow } from "./model/conversation/acp-events";
export type { AcpRefusalReason } from "./model/conversation/acp-events";
export type { AcpTurnStart, AcpTurnCompletion } from "./model/turns/acp-turn";
export { captureTaskBaseline } from './model/tauri-task-baseline';
export type { TaskBaselineCaptureResult, TaskBaselineSourceInspection } from './model/tauri-task-baseline';
export { ANALYSIS_FINDINGS_INSTRUCTION, analysisGraphFromInsight, requestsAnalysisFindings } from './model/analysis-capture/analysis-capture';
export type { AnalysisCaptureContext, AnalysisSaveState } from './model/analysis-capture/analysis-capture';
export { useAnalysisCapture } from './model/analysis-capture/use-analysis-capture';
export { TURN_SILENCE_LIMIT_MS, turnLiveness } from "./model/turn-liveness";
export { asksForSignIn, isPlainStartFailure, openRefusalOf, readAcpTrouble } from "./model/trouble/acp-trouble";
export { failedRequest } from "./model/trouble/failed-request";
export type { FailedRequest } from "./model/trouble/failed-request";
export { matchSlashCommands, slashQuery } from "./model/session-choices/slash-commands";
export type { AcpSlashCommand } from "./model/session-choices/slash-commands";
export { authRepairOf } from "./model/trouble/auth-repair";
export type { AuthRepair } from "./model/trouble/auth-repair";
export { modeCopyKey } from "./model/session-choices/mode-copy";
export { forgetRememberedChoices, offeredModels, rememberTool, rememberedTool } from "./model/session-choices/remembered-choices";
export { withoutErrorEcho } from "./model/trouble/error-echo";
export { linkSlugs } from "./model/map-presentation/link-slugs";
export { readToolCommandArgument, readToolFallbackTarget, readToolPathArgument, readToolTargets } from "./model/tool-calls/tool-targets";
export { readToolOutcome } from "./model/tool-calls/tool-outcome";
export { atlasCallIntent, parseAtlasToolCall } from '@/shared/lib/agent-chat/atlas-tool-call';
export { deriveAcpMapIntent } from "./model/map-presentation/map-intent";
export type { AcpMapIntent } from "./model/map-presentation/map-intent";
export {
  buildAcpPresentationTrace,
  presentationRelationKeysForGraphEdge,
} from "./model/map-presentation/presentation-trace";
export type {
  AcpPresentationIntent,
  AcpPresentationScene,
  AcpPresentationTrace,
  KnownRelations,
} from "./model/map-presentation/presentation-trace";
export { permissionScope } from "./model/permissions/permission-scope";
export { permissionLocality } from "./model/permissions/permission-locality";
export {
  chatWaitKeyOf,
  permissionShapeOf,
  type PermissionShape,
  runningAnswerOf,
  runningResponder,
} from "./model/permissions/running-answer";
export { proposedEditOf, type ProposedChange, type ProposedEdit } from "./model/permissions/proposed-change";
export { commandShownOf, otherArgumentsOf, spelledOut, spelledOutInProse, titleIsCommand, undrawnArgumentsOf, type ShownArgument, type ShownPart } from "./model/permissions/command-shown";
export { atlasToolMode } from "./model/permissions/atlas-tool-policy";
export { organizationPathOf, problemAdvice } from "./model/permissions/organization-write-judge";
export { foldedSegment, PATH_SEPARATOR, segmentsBelow } from "./model/permissions/path-below";
export { pathsNamedBy } from "./model/permissions/permission-request";
export {
  canonicalToolTitle,
  commandRowWords,
  isHandTool,
  isVaultTool,
  labelWithoutRepeatedPath,
  TOOL_LOOKUPS,
  isToolLookup,
  toolLabel,
  withActInWords,
  withKindFallback,
  type ToolLabel,
} from './model/tool-calls/tool-label';
