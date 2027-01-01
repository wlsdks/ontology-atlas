export { deriveTalkTurnActivity, deriveTalkTurnToolActivity } from "./model/tool-calls/talk-turn-activity";
export type { TalkTurnActivity, TalkTurnToolActivity } from "./model/tool-calls/talk-turn-activity";
export { hasTalk, runtimeOwnsWriteGate } from "./model/runtime-wiring/runtime-gate";
export { projectRootForVault, vaultMcpServers, vaultSelfReadSlot, VAULT_MCP_SERVER_NAME } from "./model/runtime-wiring/vault-mcp-server";
export { connectorServers } from "./model/runtime-wiring/connector-servers";
export { vaultChatSuggestions, type ChatSuggestionSourceState } from "./model/chat-suggestions/vault-chat-suggestions";
export type { ChatSuggestion } from "./model/chat-suggestions/chat-suggestions";
export { isPressableSuggestion, isSendableSuggestion, nextStepsBesideCodeToMap, readsOnly, subjectSuggestions } from "./model/chat-suggestions/chat-suggestions";
export type { HeldSession, KeptTalk, StaysFor, UseTalkSessionOptions, UseSession } from "./model/held-session";
export { useTalkSession } from './model/talk/use-talk-session';
export { talkProgramOf } from './model/talk/program-of-talk';
export { pageTalkWire } from './model/talk/page-talk-wire';
export type { TalkWire } from './model/talk/talk-contract';
export type { SessionTalk } from './model/talk/session-talk';
export { isFirstQuestion } from './model/talk/standing-of-talk';
export { runQuietTalk } from "./model/quiet-turn/run-quiet-talk";
export { runRoundTalk } from "./model/talk/run-round-talk";
export type { RoundCall, RoundChanges } from "./model/talk/run-round-talk";
export type { QuietTurnEnd, QuietTurnReports, QuietTurnRequest } from "./model/quiet-turn/run-quiet-talk";
export type { InvestigationSendGuard } from './model/investigation/guard';
export type { TalkEvent } from "./model/conversation/talk-events";
export type { PendingPermission } from "./model/permissions/ask-permission";
export { howLastTurnEnded, lastTurnEndedEarly, turnIdOf } from "./model/turns/ended-early";
export { isWorkRow, wordsShownOf } from "./model/conversation/talk-events";
export type { TalkRefusalReason } from "./model/conversation/talk-events";
export type { TalkTurnStart, TalkTurnCompletion } from "./model/turns/talk-turn";
export { captureTaskBaseline } from './model/tauri-task-baseline';
export type { TaskBaselineCaptureResult, TaskBaselineSourceInspection } from './model/tauri-task-baseline';
export { ANALYSIS_FINDINGS_INSTRUCTION, analysisGraphFromInsight, requestsAnalysisFindings } from './model/analysis-capture/analysis-capture';
export type { AnalysisCaptureContext, AnalysisSaveState } from './model/analysis-capture/analysis-capture';
export { useAnalysisCapture } from './model/analysis-capture/use-analysis-capture';
export { TURN_SILENCE_LIMIT_MS, turnLiveness } from "./model/turn-liveness";
export { isPlainStartFailure, openRefusalOf, readTalkTrouble } from "./model/trouble/talk-trouble";
export { useUnseenFailure } from "./model/trouble/use-unseen-failure";
export { failedRequest } from "./model/trouble/failed-request";
export type { FailedRequest } from "./model/trouble/failed-request";
export { slashQuery } from "./model/session-choices/slash-commands";
export { commandsFor, EVERYDAY_COMMANDS, firstBegunBy, beginsAKnownCommand, firstToRun, toWriteWhole, type ListedCommand } from "./model/session-choices/command-list";
export { useAnsweringAccount } from "./model/session-choices/use-answering-account";
export { isOnTheChosenAccount } from "./model/session-choices/is-on-the-chosen-account";
export { fileAt, writeFile, type NamedFile } from "./model/session-choices/named-file";
export { useFilesThatFit } from "./model/session-choices/use-files-that-fit";
export { useOwnCommands } from "./model/session-choices/use-own-commands";
export { modeCopyKey } from "./model/session-choices/mode-copy";
export { forgetRememberedChoices, rememberTool, rememberedTool } from "./model/session-choices/remembered-choices";
export { withoutErrorEcho } from "./model/trouble/error-echo";
export { linkSlugs } from "./model/map-presentation/link-slugs";
export { readToolCommandArgument, readToolFallbackTarget, readToolPathArgument, readToolTargets } from "./model/tool-calls/tool-targets";
export { readToolOutcome } from "./model/tool-calls/tool-outcome";
export { atlasCallIntent, parseAtlasToolCall } from '@/shared/lib/agent-chat/atlas-tool-call';
export { deriveTalkMapIntent } from "./model/map-presentation/map-intent";
export type { TalkMapIntent } from "./model/map-presentation/map-intent";
export {
  buildTalkPresentationTrace,
  presentationRelationKeysForGraphEdge,
} from "./model/map-presentation/presentation-trace";
export type {
  TalkPresentationIntent,
  TalkPresentationScene,
  TalkPresentationTrace,
  KnownRelations,
} from "./model/map-presentation/presentation-trace";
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
export { CLAUDE_MODELS, modelsOfRuntime } from "./model/talk/models-of-talk";
export { NO_MODEL_NAMED } from './model/talk/models-of-talk';
export { AnswererChoice } from "./ui/AnswererChoice";
export { markOfRuntime } from "./model/session-choices/agent-mark";
export { pickAhead, usePickedAhead, type PickedOfAgent } from "./model/session-choices/picked-ahead";
