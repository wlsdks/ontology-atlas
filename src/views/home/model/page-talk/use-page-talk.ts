import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useLocalVault } from "@/entities/vault-session";
import { buildChatNodeIndex } from "@/entities/knowledge-graph";
import { analysisGraphFromInsight, type AnalysisCaptureContext, type ChatSuggestion } from "@/features/agent-talk";
import type { ScreenContextSnapshot } from "@/features/vault-agent";
import { useOntologyInsight } from "@/features/vault-ontology";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { CODING_AGENT_ANSWERER, dockAnswererPreference } from "@/shared/lib/llm-connection/dock-answerer";
import { subscribeAgentChatIntent } from "@/shared/lib/agent-chat/agent-chat-intent";
import { useOpenWhereWaiting } from "@/shared/lib/agent-chat/open-where-waiting";
import { directProviderOf } from "@/shared/ui/agent-dock/answerer-picker";
import { agentChatDoor, keyBranchYieldsToRuntime, talkOpenPreference, useAppTalk, useTalkScreen, useVaultServers, type AnswererFocusRequest, type FolderCounts, type TalkOffer, type VaultAgentPrefill } from "@/widgets/agent-talk-panel";

import { isOrganizationFolder } from "@/shared/lib/vault-folder/folder-contents";
import { tellSession } from "../agent/tell-session";
import { RUNTIME_VALUE_PREFIX, useTalkAnswerer } from "../agent/use-talk-answerer";
import { useTalkSeats } from "../agent/use-talk-seats";
import { useToldTurns, type TurnFrame } from "../agent/use-told-turns";

const nothing = () => {};
const NO_SUGGESTIONS: ChatSuggestion[] = [];
/** A page tells the agent of no choice made on it. */
const NOTHING_CHOSEN: ScreenContextSnapshot = { focusedSlug: null, focusedTitle: null, focusedKind: null, lenses: [], projectTitle: null, visibleNodeCount: 0 };

export interface PageTalkOptions {
  corner: TalkOffer["moru"]["corner"];
  /** The page shows what waits, with its answers. */
  listsRequests: boolean;
  /** Names the page, whose controls are others. */
  page: string;
  isScreenOnShow: () => boolean;
}

/**
 * The app's talk beside a page: the folder's own conversation, the one the map shows, with nothing chosen
 * and nothing of the page's in it. What it says of a concept leads to the map.
 */
export function usePageTalk({ corner, listsRequests, page, isScreenOnShow }: PageTalkOptions): { isPanelOpen: boolean } {
  const { folder, doors, runtimes, screens } = useAppTalk();
  const { agentRuntimeId, agentRuntimesPending, setChatMounted, setAgentOpeningRequest, chooseAgentRuntime } = runtimes;
  const { talkPanelOpen, vaultAgentOpen, talkDockFrameOpen } = doors;
  const vault = useLocalVault("agentActivityStatus", "fileHandles", "handle", "manifest", "status");
  const { insight } = useOntologyInsight();
  const answerer = useTalkAnswerer({ folder, runtimes });
  const { agentChatUsesRuntime, directProvider, keptProvider, replaceBuiltIn } = answerer;
  const { seatDockOn, hideDock, hasEntered, enter } = useTalkSeats({ folder, doors, setChatMounted });
  const { mcpServers } = useVaultServers(folder, agentRuntimeId);
  const [answererFocus, setAnswererFocus] = useState<AnswererFocusRequest | null>(null);
  const [entries, setEntries] = useState(0);
  const [frame, setFrame] = useState<TurnFrame | null>(null);
  const [prefill, setPrefill] = useState<(VaultAgentPrefill & { folder: string | null }) | null>(null);
  const turns = useToldTurns({ folder, vault, runtimeId: agentRuntimeId, frame, setFrame });

  const doorInput = { hasRuntime: agentChatUsesRuntime, runtimeOpen: talkPanelOpen, keyOpen: vaultAgentOpen, hasAskIntent: false };
  const isPanelOpen = agentChatDoor(doorInput).open || talkDockFrameOpen;
  const keyBranchYields = keyBranchYieldsToRuntime(doorInput);
  useEffect(() => {
    if (keyBranchYields) seatDockOn(true);
  }, [keyBranchYields, seatDockOn]);

  // The map reads this as it comes: a talk hidden beside a page is hidden there too.
  useOpenWhereWaiting(answerer.codingAgentReady ? folder : null, DESTINATION_ADDRESS.map, nothing, talkDockFrameOpen, true);

  // Before the page's first paint, so it is laid out at its narrow width and the panel never comes in by itself.
  const arrivedIn = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (folder === null || arrivedIn.current === folder) return;
    arrivedIn.current = folder;
    if (isPanelOpen || !talkOpenPreference.read()) return;
    screens.standOpen();
    seatDockOn(agentChatUsesRuntime);
  }, [agentChatUsesRuntime, folder, isPanelOpen, screens, seatDockOn]);

  const close = useCallback(() => {
    talkOpenPreference.write(false);
    hideDock();
    setAgentOpeningRequest(null);
  }, [hideDock, setAgentOpeningRequest]);
  const toggle = useCallback(() => {
    if (isPanelOpen) {
      close();
      return;
    }
    talkOpenPreference.write(true);
    setAnswererFocus(null);
    setEntries((count) => count + 1);
    seatDockOn(agentChatUsesRuntime);
    enter();
  }, [agentChatUsesRuntime, close, enter, isPanelOpen, seatDockOn]);
  const chooseAnswerer = useCallback((value: string) => {
    const direct = directProviderOf(value);
    const runtimeId = value.startsWith(RUNTIME_VALUE_PREFIX) ? value.slice(RUNTIME_VALUE_PREFIX.length) : null;
    if (direct === null && (runtimeId === null || !folder)) return;
    if (keptProvider !== null && direct !== keptProvider) replaceBuiltIn();
    dockAnswererPreference.write(direct ?? CODING_AGENT_ANSWERER);
    if (runtimeId !== null) chooseAgentRuntime(runtimeId);
    else setAgentOpeningRequest(null);
    setAnswererFocus({ dock: direct === null ? "runtime" : "key", nonce: Date.now() });
    seatDockOn(direct === null);
    enter();
  }, [chooseAgentRuntime, enter, folder, keptProvider, replaceBuiltIn, seatDockOn, setAgentOpeningRequest]);

  // A page that asks for one agent's talk gets it here, and so does a draft about this folder. Any other request with words, or for whichever agent is ready, is the map's.
  const { codingAgentAnswerers, codingAgentReady, builtInAtWork } = answerer;
  useEffect(() => subscribeAgentChatIntent((runtimeId, prompt, vaultRoot, mode) => {
    if (mode === "draft" && prompt !== null && runtimeId === null && vaultRoot === folder && agentRuntimeId !== null && codingAgentReady && !builtInAtWork && isScreenOnShow()) {
      setPrefill({ text: prompt, nonce: Date.now(), isKept: true, folder });
      chooseAnswerer(`${RUNTIME_VALUE_PREFIX}${agentRuntimeId}`);
      talkOpenPreference.write(true);
      setAnswererFocus(null);
      setEntries((count) => count + 1);
      return true;
    }
    if (prompt !== null || builtInAtWork || !isScreenOnShow() || !codingAgentAnswerers.some(({ id }) => id === runtimeId)) return false;
    chooseAnswerer(`${RUNTIME_VALUE_PREFIX}${runtimeId}`);
    talkOpenPreference.write(true);
    // The person came to write, so the box takes the keyboard and not the picker.
    setAnswererFocus(null);
    setEntries((count) => count + 1);
    return true;
  }), [agentRuntimeId, builtInAtWork, chooseAnswerer, codingAgentAnswerers, codingAgentReady, folder, isScreenOnShow]);

  const navigate = useNavigate({ from: "/$locale" });
  const onSelect = useCallback((id: string) => void navigate({ ...DESTINATION_ADDRESS.map, search: { p: id } }), [navigate]);
  const nodes = insight?.nodes;
  const onSuggestionAction = useCallback((suggestion: ChatSuggestion) => {
    if (suggestion.kind !== "connectSource") return false;
    // The code folder is connected on the project's sheet, which the map opens.
    const project = nodes?.find((node) => node.kind === "project");
    if (project) onSelect(project.id);
    else void navigate(DESTINATION_ADDRESS.map);
    return true;
  }, [navigate, nodes, onSelect]);

  const concepts = nodes?.length;
  // Only what this page shows too may be counted, which is none of the map's counts.
  const counts = useMemo<FolderCounts | null>(() => (concepts === undefined || isOrganizationFolder(vault.manifest) ? null : { concepts, toReview: 0, changedLately: 0, latelyDays: 0 }), [concepts, vault.manifest]);
  const knownSlugs = useMemo(() => new Set(buildChatNodeIndex(nodes).keys()), [nodes]);
  const { status, handle, fileHandles, manifest, open } = vault;
  const offered = useMemo(() => ({ status, handle, fileHandles, manifest, open }), [status, handle, fileHandles, manifest, open]);
  const captureContext = useMemo<AnalysisCaptureContext>(() => ({
    mode: "meaning", surface: "map", handle, writable: status === "loaded", fileHandles,
    scope: { projectSlug: null, projectUid: null, targetSlugs: [], profileSlug: null },
    graph: analysisGraphFromInsight(insight), sourceFingerprint: null, profileHash: null,
  }), [fileHandles, handle, insight, status]);
  const { turnStartedAtRef } = turns;
  const isTurnRunning = useCallback(() => turnStartedAtRef.current !== null, [turnStartedAtRef]);
  const moru = useMemo(() => ({ mayStand: true, arrival: `${page}:${status}`, corner, listsRequests }), [corner, listsRequests, page, status]);

  useTalkScreen({
    folder, vault: offered, insight, door: DESTINATION_ADDRESS.map, isScreenOnShow,
    chosenConcept: null, chosenRelation: null, suggestions: NO_SUGGESTIONS, knownSlugs, knownRelations: undefined, screenContext: NOTHING_CHOSEN,
    prefill: prefill?.folder === folder ? prefill : null, askPrefill: null, presentation: null, basis: null,
    usesRuntime: agentChatUsesRuntime, directProvider, localEndpoint: answerer.localEndpoint,
    directAnswerers: answerer.directAnswerers, codingAgentAnswerers: answerer.codingAgentAnswerers, chooseAnswerer, answererFocus,
    returnedOnItsOwn: true, putAway: false, close, hasEntered, enter, entries,
    isLookingForAgent: agentRuntimesPending && !agentChatUsesRuntime && directProvider === null, counts,
    isPanelOpen, toggle, onPanelMoves: nothing, moru,
    nodes, liveWork: turns.liveWork, isBuiltInAtWork: answerer.builtInAtWork,
    onSelect, onHoverSlug: nothing, onSuggestionAction, onMapIntent: nothing, onRelationPreview: nothing,
    mcpServers, tellTurn: turns.tellTurn, isTurnRunning, onWorkReceipt: turns.keepReceipt, onSessionTold: tellSession,
    captureTaskBaseline: undefined, captureContext, captureState: null, setCaptureState: nothing, onTurnStarted: noCapture,
    reports: null, asked: null, own: null, outOfSight: null,
  });
  return { isPanelOpen };
}

const noCapture = () => null;
