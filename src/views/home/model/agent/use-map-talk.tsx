import { useCallback, useMemo, type ComponentProps } from "react";

import { useTalkScreen, type AskedBeside, type FolderCounts, type OwnTalk, type TalkDoors, type TalkRuntimes, type VaultAgentPrefill } from "@/widgets/agent-talk-panel";
import { useMapEvidenceStates, useToReviewCounts } from "@/features/vault-ontology";
import { useFixChecksUnderWay, useShownFixConversation } from "@/features/workarounds-fix";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { useIsScreenOnShow } from "@/shared/lib/navigation/use-is-screen-on-show";
import type { ChatSuggestion } from "@/features/agent-talk";

import { FixConversationPanel } from "../../ui/map-overlays/FixConversationPanel";
import type { useTopologyAuthoring } from "../authoring/use-topology-authoring";
import type { QuestionBasis } from "../map-features/panel-questions";
import type { PanelQuestionSeat } from "../map-features/use-panel-question";
import type { useMoruOfMap } from "../moru/use-moru-of-map";
import type { useTopologyCanvasFocus } from "../use-topology-canvas-focus";
import type { useTopologyNavigationActions } from "../use-topology-navigation-actions";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";
import { tellSession } from "./tell-session";
import type { useFirstMapRun } from "./use-first-map-run";
import type { useTopologyAgentActivity } from "./use-topology-agent-activity";
import type { useTopologyAgentOrchestration } from "./use-topology-agent-orchestration";
import type { useTopologyTurnCapture } from "./use-topology-turn-capture";

interface Options {
  /** What the Map's start screen hears of the turn that makes the first map. */
  firstMapReports: ReturnType<typeof useFirstMapRun>["reports"];
  /** The question asked from a listed feature's panel, and whether that panel is open. */
  panelQuestion: PanelQuestionSeat;
  panelOpen: boolean;
  questionBasis: QuestionBasis | null;
  moru: Pick<ReturnType<typeof useMoruOfMap>, "toggle" | "onPanelMoves" | "mayStand" | "arrival" | "corner">;
  vaultAgentPrefill: VaultAgentPrefill | null;
  chatSuggestions: ChatSuggestion[];
  asksForPresentation: boolean;
  doors: Pick<TalkDoors, "talkPanelOpen">;
  runtimes: Pick<TalkRuntimes, "agentRuntime" | "chatMounted">;
  topologyCanvasFocus: Pick<ReturnType<typeof useTopologyCanvasFocus>, "chatKnownSlugs" | "chatKnownRelations" | "handleChatHoverSlug">;
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "edgePanelModel" | "setTalkRelationPreview">;
  topologyTurnCapture: ReturnType<typeof useTopologyTurnCapture>;
  topologyAgentActivity: Pick<
    ReturnType<typeof useTopologyAgentActivity>,
    "agentLiveWork" | "talkTurnStartedAtRef" | "sessionMcpServers" | "handleTalkTurnActivityChange" | "handleAgentWorkReceipt"
  >;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleSelect" | "handleChatSuggestionAction" | "handleTalkMapIntent">;
  topologyAgentOrchestration: Pick<
    ReturnType<typeof useTopologyAgentOrchestration>,
    | "hideTalk" | "hasEntered" | "enter" | "entries" | "isLookingForAgent" | "vaultAgentScreenContext" | "askPrefill" | "runtimeChatOpen" | "businessFlowRequest" | "conversationReturnedOnItsOwn"
    | "conversationPutAway" | "chooseAnswerer" | "answererFocus" | "directAnswerers" | "codingAgentAnswerers" | "directProvider" | "localEndpoint"
    | "agentChatUsesRuntime" | "agentDockOpen" | "builtInAtWork"
  >;
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "gitVaultPath" | "ontologyInsight" | "vault" | "selectedOntologyNode" | "recentChanges">;
}

/**
 * What the map gives the app's talk: the concept chosen on it, what its answers do to it, and the
 * conversations that are the map's own. A fix's takes the seat; a feature's question answers beside it.
 */
export function useMapTalk({
  firstMapReports, panelQuestion, panelOpen, questionBasis, moru, vaultAgentPrefill, chatSuggestions, asksForPresentation, doors, runtimes,
  topologyCanvasFocus, topologyAuthoring, topologyTurnCapture, topologyAgentActivity, topologyNavigationActions, topologyAgentOrchestration, topologyVaultReadModel,
}: Options): void {
  const isScreenOnShow = useIsScreenOnShow();
  const { gitVaultPath: folder, ontologyInsight, vault, selectedOntologyNode } = topologyVaultReadModel;
  const { agentRuntime, chatMounted } = runtimes;
  const { talkTurnStartedAtRef, sessionMcpServers, handleTalkTurnActivityChange, handleAgentWorkReceipt } = topologyAgentActivity;
  const { analysisCapture, meaningAnalysisContext, captureTaskBaseline } = topologyTurnCapture;
  const orchestration = topologyAgentOrchestration;
  const { handleSelect } = topologyNavigationActions;

  const { status, handle, fileHandles, manifest, open } = vault;
  const offeredVault = useMemo(() => ({ status, handle, fileHandles, manifest, open }), [status, handle, fileHandles, manifest, open]);
  const onSelect = useCallback((slug: string) => handleSelect(slug), [handleSelect]);
  const nodes = ontologyInsight?.nodes;
  const evidence = useMapEvidenceStates({ nodes, enabled: orchestration.agentDockOpen });
  const review = useToReviewCounts(nodes, evidence);
  const { recentNodeIds, windowDays, reading: isGitRead } = topologyVaultReadModel.recentChanges;
  const isCounted = nodes !== undefined && (nodes.length === 0 || (review !== null && evidence.availability !== "reading" && !isGitRead));
  const concepts = nodes?.length ?? 0;
  const toReview = review?.kind === "due" ? review.total : 0;
  const counts = useMemo<FolderCounts | null>(
    () => (isCounted ? { concepts, toReview, changedLately: recentNodeIds.size, latelyDays: windowDays } : null),
    [concepts, isCounted, recentNodeIds, toReview, windowDays],
  );
  const { mayStand, arrival, corner } = moru;
  const standing = useMemo(() => ({ mayStand, arrival, corner }), [mayStand, arrival, corner]);
  const isTurnRunning = useCallback(() => talkTurnStartedAtRef.current !== null, [talkTurnStartedAtRef]);

  const fix = useShownFixConversation();
  const checks = useFixChecksUnderWay();
  const fixPanel = (props: Pick<ComponentProps<typeof FixConversationPanel>, "fix" | "sessionEnabled" | "putAway">) => (
    agentRuntime && folder
      ? <FixConversationPanel key={props.fix.conversation.key} runtime={agentRuntime} mcpServers={sessionMcpServers} onTurnActivityChange={handleTalkTurnActivityChange} {...props} />
      : null
  );
  const own: OwnTalk | null = fix && {
    key: fix.conversation.key, label: fix.branch, hide: fix.hide, panel: fixPanel({ fix, sessionEnabled: doors.talkPanelOpen }),
  };
  /** A check runs on while the panel shows something else, such as the conversation of the fix it checks. */
  const checksOutOfSight = checks.filter(({ conversation }) => !(orchestration.runtimeChatOpen || chatMounted) || conversation.key !== fix?.conversation.key);

  const isAsked = agentRuntime !== null && folder !== null && questionBasis?.vaultPath === folder && questionBasis.nonce === panelQuestion.nonce;
  const askedKey = isAsked ? `map-question:${folder}:${questionBasis.sourceRoot ?? ""}:${agentRuntime.id}` : null;
  const askedLabel = isAsked ? questionBasis.label : null;
  const askedGoesOn = panelOpen || panelQuestion.run?.state === "running";
  const { refuse, reports } = panelQuestion;
  const asked = useMemo<AskedBeside | null>(
    () => (askedKey === null || reports === null ? null : { key: askedKey, label: askedLabel, goesOn: askedGoesOn, refuse, reports }),
    [askedKey, askedLabel, askedGoesOn, refuse, reports],
  );

  useTalkScreen({
    folder, vault: offeredVault, insight: ontologyInsight, door: DESTINATION_ADDRESS.map, isScreenOnShow,
    chosenConcept: selectedOntologyNode, chosenRelation: topologyAuthoring.edgePanelModel?.sentence ?? null,
    suggestions: chatSuggestions, knownSlugs: topologyCanvasFocus.chatKnownSlugs, knownRelations: topologyCanvasFocus.chatKnownRelations,
    screenContext: orchestration.vaultAgentScreenContext,
    prefill: vaultAgentPrefill, askPrefill: orchestration.askPrefill, presentation: asksForPresentation ? orchestration.businessFlowRequest : null,
    basis: questionBasis,
    usesRuntime: orchestration.agentChatUsesRuntime, directProvider: orchestration.directProvider, localEndpoint: orchestration.localEndpoint,
    directAnswerers: orchestration.directAnswerers, codingAgentAnswerers: orchestration.codingAgentAnswerers,
    chooseAnswerer: orchestration.chooseAnswerer, answererFocus: orchestration.answererFocus,
    returnedOnItsOwn: orchestration.conversationReturnedOnItsOwn, putAway: orchestration.conversationPutAway, close: orchestration.hideTalk,
    hasEntered: orchestration.hasEntered, enter: orchestration.enter, entries: orchestration.entries, isLookingForAgent: orchestration.isLookingForAgent, counts,
    isPanelOpen: orchestration.agentDockOpen, toggle: moru.toggle, onPanelMoves: moru.onPanelMoves, moru: standing,
    nodes: ontologyInsight?.nodes, liveWork: topologyAgentActivity.agentLiveWork, isBuiltInAtWork: orchestration.builtInAtWork,
    onSelect, onHoverSlug: topologyCanvasFocus.handleChatHoverSlug, onSuggestionAction: topologyNavigationActions.handleChatSuggestionAction,
    onMapIntent: topologyNavigationActions.handleTalkMapIntent, onRelationPreview: topologyAuthoring.setTalkRelationPreview,
    mcpServers: sessionMcpServers, tellTurn: handleTalkTurnActivityChange, isTurnRunning, onWorkReceipt: handleAgentWorkReceipt, onSessionTold: tellSession,
    captureTaskBaseline, captureContext: meaningAnalysisContext, captureState: analysisCapture.state, setCaptureState: analysisCapture.setState,
    onTurnStarted: analysisCapture.onTurnStarted, reports: firstMapReports, asked, own,
    outOfSight: agentRuntime && folder && checksOutOfSight.length > 0 ? checksOutOfSight.map((check) => (
      <div key={check.conversation.key} hidden data-testid="map-fix-check">{fixPanel({ fix: check, sessionEnabled: true, putAway: true })}</div>
    )) : null,
  });
}
