import type { useTopologyAuthoring } from "../authoring/use-topology-authoring";
import type { useTopologyGraphProjection } from "../map-canvas/use-topology-graph-projection";
import type { useTopologyIndexPresentation } from "../index-panel/use-topology-index-presentation";
import type { useTopologyPreferences } from "../use-topology-preferences";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import { buildBusinessFlowRequest, nodeIntent, screenIntentFor, sentenceForIntent, type FirstWordsLabels, type MovedEvidence, type ScreenContextSnapshot } from "@/features/vault-agent";
import { buildFromCodePrompt, isBuildFromCodePrompt } from "@/features/first-run-starter";
import { moruShownPreference } from "@/features/moru";
import { firstMapSource } from "@/shared/lib/vault-folder/project-vault-dir";
import { consumeQueuedAgentChatIntent, subscribeAgentChatIntent, type AgentChatIntentMode } from "@/shared/lib/agent-chat/agent-chat-intent";
import { RIGHT_DOCK_WIDTH_VAR } from "@/shared/lib/overlays/right-dock-reserve";
import { getTauriVaultRootPath, isTauriVaultRuntime } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { CODING_AGENT_ANSWERER, dockAnswererPreference, resolveDockAnswerer } from "@/shared/lib/llm-connection/dock-answerer";
import { hostOfBaseUrl } from "@/shared/lib/llm-connection/local-endpoint";
import { isLoopbackAuthority } from "@/shared/lib/llm-connection/loopback";
import { LOCAL_PROVIDER } from "@/shared/lib/llm-connection/tauri-secrets";
import { useDirectConnections } from "@/shared/lib/llm-connection/use-direct-connections";
import { directProviderOf, type DirectAnswerer } from "@/shared/ui/agent-dock/answerer-picker";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { useKeptConnection, useReturningConversation } from "@/widgets/vault-agent-panel";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import { agentChatDoor, keyBranchYieldsToRuntime, talkOpenPreference, useAppTalk, type AnswererFocusRequest, type TalkDoors, type TalkRuntimes, type VaultAgentPrefill } from "@/widgets/acp-chat-panel";
import { heldChatDelivery, isHeldChatRequestForOpenFolder } from "./held-chat-request";
import { planRouteAskDockSync, type RouteAskDockRequest } from "./route-ask-dock-sync";
import { useConversationStow } from "./use-conversation-stow";
import { useHeldPromptGivenBack } from "./use-held-prompt-given-back";
import type { CodeReaderRoom } from "../inspector/use-code-reader-room";
/** The coding-agent dock's picker value for a tool. */
const RUNTIME_VALUE_PREFIX = "runtime:";
function hashAskRequest(kind: string, ref: string): number {
  const source = `${kind}:${ref}`;
  let hash = 0;
  for (let index = 0; index < source.length; index += 1) {
    hash = (hash * 31 + source.charCodeAt(index)) | 0;
  }
  return hash;
}
interface Options {
  setOntologySearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setVaultAgentPrefill: React.Dispatch<React.SetStateAction<VaultAgentPrefill | null>>;
  routeState: import("@/views/home/model/route-state/url-state").HomeRouteState;
  agentDockTouchedRef: React.RefObject<boolean>;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  codeReaderRoom: Pick<CodeReaderRoom, "state" | "withdraw">;
  topologyIndexPresentation: Pick<ReturnType<typeof useTopologyIndexPresentation>, "handleIndexTabExpand">;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "businessFlowRequestText">;
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "setCreateNodeOpen">;
  homeWorkbenchController: Pick<
    TalkDoors,
    | "acpDockFrameOpenRef"
    | "setAcpChatOpen"
    | "setAcpDockFrameOpen"
    | "setVaultAgentOpen"
    | "acpChatOpen"
    | "vaultAgentOpen"
    | "acpDockFrameOpen"
  >;
  acpRuntimeController: Pick<
    TalkRuntimes,
    | "acpRuntime"
    | "acpRuntimes"
    | "chooseAcpRuntime"
    | "setChatMounted"
    | "setAgentOpeningRequest"
    | "chatWidth"
    | "acpRuntimesPending"
    | "requestedAcpRuntimeRef"
    | "setAcpRuntimeId"
    | "pendingAgentChatPromptRef"
    | "setPendingAgentChatRuntimeId"
    | "pendingAgentChatRuntimeId"
  >;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "realmTitle" | "ontologyMapGraph">;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    | "selectedOntologyNode"
    | "spotlightOn"
    | "gitVaultPath"
    | "tAgent"
    | "vaultConceptGaps"
    | "vault"
  >;
}
export function useTopologyAgentOrchestration({
  setOntologySearchOpen, setVaultAgentPrefill, routeState, agentDockTouchedRef, setRouteState,
  topologyVaultReadModel, topologyGraphProjection, acpRuntimeController,
  homeWorkbenchController, topologyAuthoring, topologyPreferences, topologyIndexPresentation, codeReaderRoom
}: Options) {
  const { screens } = useAppTalk();
  const { selectedOntologyNode, spotlightOn, gitVaultPath, tAgent, vaultConceptGaps, vault } = topologyVaultReadModel;
  const { realmTitle, ontologyMapGraph } = topologyGraphProjection;
  const visibleNodeCount = ontologyMapGraph.nodes.length;
  const vaultHandle = vault.handle;
  const vaultConceptGapsRef = useLatestRef(vaultConceptGaps);
  const {
    acpRuntime, acpRuntimes, chooseAcpRuntime, setChatMounted, setAgentOpeningRequest, chatWidth,
    requestedAcpRuntimeRef, setAcpRuntimeId, pendingAgentChatPromptRef, setPendingAgentChatRuntimeId,
    pendingAgentChatRuntimeId, acpRuntimesPending
  } = acpRuntimeController;
  const {
    acpDockFrameOpenRef, setAcpChatOpen, setAcpDockFrameOpen, setVaultAgentOpen,
    acpChatOpen, vaultAgentOpen, acpDockFrameOpen
  } = homeWorkbenchController;
  const { setCreateNodeOpen } = topologyAuthoring;
  const { businessFlowRequestText } = topologyPreferences;
  const { handleIndexTabExpand } = topologyIndexPresentation;


  /**
   * Injected every turn, so the model never needs a tool for it. Names match the screen
   * (`resolveNodeAgentTarget`), since a pasted handoff works only if human and agent use one name.
   */
  const vaultAgentScreenContext = useMemo<ScreenContextSnapshot>(() => {
    const target = resolveNodeAgentTarget(selectedOntologyNode);
    return {
      focusedSlug: target.ref,
      focusedTitle: selectedOntologyNode?.title ?? null,
      focusedKind: selectedOntologyNode?.kind ?? null,
      lenses: spotlightOn ? ["recent-changes"] : [],
      projectTitle: realmTitle ?? null,
      visibleNodeCount,
    };
  }, [selectedOntologyNode, spotlightOn, realmTitle, visibleNodeCount]);

  /**
   * One chat panel, one door: whoever the person chose in the dock's picker, else the detected
   * coding agent (ACP, with this folder's MCP tools), else a key or local model; never both at once.
   */
  const codingAgentReady = Boolean(acpRuntime && gitVaultPath);
  const directConnections = useDirectConnections();
  const chosenAnswerer = dockAnswererPreference.use();
  const { provider: keptProvider, atWork: builtInAtWork, replace: replaceBuiltIn, letGo: letBuiltInGo } = useKeptConnection(gitVaultPath);
  const answerer = keptProvider
    ?? resolveDockAnswerer({ chosen: chosenAnswerer, codingAgentReady, directProviders: directConnections.providers });
  const agentChatUsesRuntime = answerer === CODING_AGENT_ANSWERER;
  const directProvider = answerer === CODING_AGENT_ANSWERER ? null : answerer;

  /** Set while a dock opened by the picker; that dock's picker takes focus instead of its usual control. */
  const [answererFocus, setAnswererFocus] = useState<AnswererFocusRequest | null>(null);

  /** Seats who answers in the open panel, and touches nothing else of the screen. */
  const seatDockOn = useCallback((usesRuntime: boolean) => {
    if (usesRuntime) {
      setChatMounted(true);
      if (!acpDockFrameOpenRef.current) setAcpChatOpen(false);
      setAcpDockFrameOpen(true);
      setVaultAgentOpen(false);
    } else {
      setAcpDockFrameOpen(false);
      setVaultAgentOpen(true);
      setAcpChatOpen(false);
    }
  }, [acpDockFrameOpenRef, setChatMounted, setAcpChatOpen, setAcpDockFrameOpen, setVaultAgentOpen]);
  /** The folder whose talk the person went into: an open panel alone starts nothing and asks nothing. */
  const [enteredIn, setEnteredIn] = useState<string | null | undefined>(undefined);
  const hasEntered = enteredIn === gitVaultPath;
  const enter = useCallback(() => setEnteredIn(gitVaultPath), [gitVaultPath]);
  const openDockOn = useCallback((usesRuntime: boolean) => {
    seatDockOn(usesRuntime);
    enter();
    setOntologySearchOpen(false);
    setCreateNodeOpen(false);
  }, [enter, seatDockOn, setOntologySearchOpen, setCreateNodeOpen]);

  /** Counts the presses that lead into the talk, which may stand open already. */
  const [entries, setEntries] = useState(0);
  const openVaultAgent = useCallback(() => {
    setAnswererFocus(null);
    setEntries((count) => count + 1);
    openDockOn(agentChatUsesRuntime);
  }, [openDockOn, agentChatUsesRuntime]);

  /**
   * A request only the coding agent can take (it names the agent's tools) makes it the answerer;
   * with none ready the dock opens as it would anyway. While the built-in agent is at work it would
   * only wait for the folder there, so the conversation it waits for is shown.
   */
  const builtInAtWorkRef = useLatestRef(builtInAtWork);
  const openCodingAgent = useCallback(() => {
    if (builtInAtWorkRef.current) {
      openDockOn(false);
      return;
    }
    letBuiltInGo();
    if (codingAgentReady) dockAnswererPreference.write(CODING_AGENT_ANSWERER);
    setAnswererFocus(null);
    setEntries((count) => count + 1);
    openDockOn(codingAgentReady);
  }, [builtInAtWorkRef, codingAgentReady, letBuiltInGo, openDockOn]);

  const tChat = useTranslations("acpChat");
  /** The transcript shows the first-map instruction as one line in the app's language; the agent reads all of it. */
  const firstMapShown = useCallback(
    (prompt: string) => (isBuildFromCodePrompt(prompt) ? tChat("firstMapRequest") : undefined),
    [tChat],
  );

  const pendingAgentChatModeRef = useRef<AgentChatIntentMode>("send");
  const giveHeldPromptBackRef = useLatestRef(useHeldPromptGivenBack({
    held: pendingAgentChatRuntimeId !== undefined, promptRef: pendingAgentChatPromptRef, modeRef: pendingAgentChatModeRef,
    nameOf: (prompt) => firstMapShown(prompt) ?? prompt,
  }));

  /**
   * The dock's picker: a coding agent (`runtime:<id>`) or a key or local model (`direct:<provider>`).
   * The choice is remembered on this computer and the dock swaps at once; the newly shown dock asks
   * for consent before a direct connection sends anything. What waits for the coding agent is given
   * back: behind the other dock it would be sent out of sight.
   */
  const chooseAnswerer = useCallback((value: string) => {
    const direct = directProviderOf(value);
    const runtimeId = value.startsWith(RUNTIME_VALUE_PREFIX) ? value.slice(RUNTIME_VALUE_PREFIX.length) : null;
    if (direct === null && (runtimeId === null || !gitVaultPath)) return;
    if (keptProvider !== null && direct !== keptProvider) replaceBuiltIn();
    dockAnswererPreference.write(direct ?? CODING_AGENT_ANSWERER);
    if (runtimeId !== null) chooseAcpRuntime(runtimeId);
    else {
      setAgentOpeningRequest(null);
      giveHeldPromptBackRef.current(null);
      setPendingAgentChatRuntimeId(undefined);
    }
    const usesRuntime = direct === null;
    setAnswererFocus({ dock: usesRuntime ? "runtime" : "key", nonce: Date.now() });
    openDockOn(usesRuntime);
  }, [chooseAcpRuntime, gitVaultPath, giveHeldPromptBackRef, keptProvider, openDockOn, replaceBuiltIn, setAgentOpeningRequest, setPendingAgentChatRuntimeId]);

  const directAnswerers = useMemo<DirectAnswerer[]>(
    () => (directConnections.providers ?? []).map((provider) => {
      if (provider !== LOCAL_PROVIDER) return { provider, label: tAgent(`provider.${provider}`), kind: tAgent("connection.badgeKey") };
      const host = hostOfBaseUrl(directConnections.localEndpoint?.baseUrl ?? "");
      return {
        provider,
        label: directConnections.localEndpoint?.model || host,
        kind: tAgent(isLoopbackAuthority(host) ? "connection.badgeLocal" : "connection.badgeAddress"),
      };
    }),
    [directConnections, tAgent],
  );
  const codingAgentAnswerers = useMemo(
    () => (gitVaultPath ? acpRuntimes.map(({ id, label }) => ({ id, label })) : []),
    [acpRuntimes, gitVaultPath],
  );

  const firstWordsLabels = useMemo<FirstWordsLabels>(
    () => ({
      missingDefinition: (title) => tAgent("firstWords.missingDefinition", { title }),
      missingDomain: (title) => tAgent("firstWords.missingDomain", { title }),
      missingRelations: (title) => tAgent("firstWords.missingRelations", { title }),
      impact: (title) => tAgent("firstWords.impact", { title }),
      codeChanged: (title, path) => tAgent("firstWords.codeChanged", { title, path }),
      codeGone: (title, path) => tAgent("firstWords.codeGone", { title, path }),
      mapReview: tAgent("firstWords.mapReview"),
      documentsOnly: (count) => tAgent("firstWords.documentsOnly", { count }),
      codeOnly: tAgent("firstWords.codeOnly"),
      emptyVault: tAgent("firstWords.emptyVault"),
    }),
    [tAgent],
  );

  const askAgentAboutSelectedNode = useCallback((moved: MovedEvidence | null) => {
    const intent = screenIntentFor(selectedOntologyNode, vaultConceptGapsRef.current, moved);
    if (!intent) return;
    setVaultAgentPrefill({
      text: sentenceForIntent(intent, firstWordsLabels),
      nonce: Date.now(),
    });
    openVaultAgent();
  }, [selectedOntologyNode, vaultConceptGapsRef, setVaultAgentPrefill, firstWordsLabels, openVaultAgent]);

  // Written for the folder it was asked in, so it goes with that folder.
  const [askedFolder, setAskedFolder] = useState(gitVaultPath);
  if (askedFolder !== gitVaultPath) {
    setAskedFolder(gitVaultPath);
    if (askedFolder !== null) setVaultAgentPrefill(null);
  }

  const askAgentAboutMissingName = useCallback((name: string) => {
    setVaultAgentPrefill({ text: tAgent("firstWords.notOnMap", { query: name }), nonce: Date.now() });
    openVaultAgent();
  }, [setVaultAgentPrefill, tAgent, openVaultAgent]);

  const BUSINESS_FLOW_PREFILL_NONCE = 0;
  const businessFlowRequest = useMemo(
    () => buildBusinessFlowRequest({ request: businessFlowRequestText }),
    [businessFlowRequestText],
  );

  const askPrefill = useMemo(() => {
    // Rebuilt from the app's localized string, so no sentence rides a shared URL and old links get
    // today's request.
    if (routeState.askBusinessFlow) {
      return {
        text: businessFlowRequest,
        nonce: BUSINESS_FLOW_PREFILL_NONCE,
      };
    }
    if (!routeState.askIntent) return null;
    const intent = nodeIntent(selectedOntologyNode, routeState.askIntent);
    if (!intent) return null;
    return {
      text: sentenceForIntent(intent, firstWordsLabels),
      // The same URL gives the same value, so a render never overwrites the draft.
      nonce: hashAskRequest(routeState.askIntent, "ref" in intent ? intent.ref : ""),
    };
  }, [
    routeState.askBusinessFlow,
    routeState.askIntent,
    selectedOntologyNode,
    firstWordsLabels,
    businessFlowRequest,
  ]);

  /**
   * A route request must open the physical dock (`acpDockFrameOpen`), or it owns a zero-width
   * panel. Remembering request and branch keeps keystrokes from reopening it; a late-discovered
   * runtime may replace the key branch once. Closing marks the dock touched before clearing the
   * URL, so the next render cannot reopen it.
   */
  const routeAskDockRequestRef = useRef<RouteAskDockRequest | null>(null);
  useEffect(() => {
    const requestKey = askPrefill
      ? `${askPrefill.nonce}:${askPrefill.text}`
      : null;
    const branch = agentChatUsesRuntime ? "runtime" : "key";
    const plan = planRouteAskDockSync({
      requestKey,
      branch,
      touched: agentDockTouchedRef.current,
      previous: routeAskDockRequestRef.current,
    });
    routeAskDockRequestRef.current = plan.next;
    if (plan.resetTouched) {
      agentDockTouchedRef.current = false;
    }
    if (plan.shouldOpen) openVaultAgent();
  }, [agentChatUsesRuntime, agentDockTouchedRef, askPrefill, openVaultAgent]);

  /** Closing also withdraws the URL request, or the derived state reopens the panel. */
  const closeVaultAgent = useCallback(() => {
    agentDockTouchedRef.current = true;
    // Stays drawn through the close so the exit animation can run; `Surface` reports `onExited` to
    // unmount.
    // Set here too because a URL request never goes through this function.
    setChatMounted(true);
    setAcpDockFrameOpen(false);
    setVaultAgentOpen(false);
    setAcpChatOpen(false);
    setEnteredIn(undefined);
    setVaultAgentPrefill(null);
    setAgentOpeningRequest(null);
    setRouteState(
      { askIntent: null, askBusinessFlow: false },
      { replace: true },
    );
  }, [agentDockTouchedRef, setChatMounted, setAcpDockFrameOpen, setVaultAgentOpen, setAcpChatOpen, setVaultAgentPrefill, setAgentOpeningRequest, setRouteState]);

  /** The person shows or hides the talk, which every folder and the next start then keep. */
  const showTalk = useCallback(() => {
    talkOpenPreference.write(true);
    openVaultAgent();
  }, [openVaultAgent]);
  const hideTalk = useCallback(() => {
    talkOpenPreference.write(false);
    closeVaultAgent();
  }, [closeVaultAgent]);

  const doorInput = {
    hasRuntime: agentChatUsesRuntime,
    runtimeOpen: acpChatOpen,
    keyOpen: vaultAgentOpen,
    hasAskIntent: Boolean(askPrefill),
  };
  const {
    runtime: runtimeChatOpen,
    key: keyChatOpen,
    open: agentChatOpen,
  } = agentChatDoor(doorInput);
  const keyBranchYields = keyBranchYieldsToRuntime(doorInput);
  useEffect(() => {
    if (keyBranchYields) seatDockOn(true);
  }, [keyBranchYields, seatDockOn]);
  const agentDockOpen = agentChatOpen || acpDockFrameOpen;
  const isMoruShown = moruShownPreference.use();
  const conversationDoors = useMemo(
    () => ({ acpDockFrameOpen, vaultAgentOpen, acpChatOpen }),
    [acpDockFrameOpen, vaultAgentOpen, acpChatOpen],
  );
  const { putAway: conversationPutAway, returnedOnItsOwn: conversationReturnedOnItsOwn, comesBack: conversationComesBack } = useConversationStow({
    room: codeReaderRoom,
    agentDockOpen,
    doors: conversationDoors,
    setAcpDockFrameOpen,
    setVaultAgentOpen,
    setAcpChatOpen,
    setChatMounted,
  });
  useReturningConversation({
    codingAgentFolder: codingAgentReady ? gitVaultPath : null,
    builtInFolder: directProvider ? gitVaultPath : null,
    // While the code reader holds its room the dock is closed, and not by the person.
    isCodingDockOpen: codeReaderRoom.state === "held" ? undefined : acpDockFrameOpen,
    staysPutAway: isMoruShown && isTauriVaultRuntime(),
    open: (agent, because) => {
      if (because === "leftOpen") {
        conversationComesBack();
        seatDockOn(agent === "coding");
      } else openDockOn(agent === "coding");
    },
  });

  // Before the first paint of a folder, so the talk stands there and never comes in by itself.
  const arrivedIn = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (gitVaultPath === null || arrivedIn.current === gitVaultPath) return;
    arrivedIn.current = gitVaultPath;
    if (agentDockOpen || !talkOpenPreference.read() || !isTauriVaultRuntime()) return;
    conversationComesBack();
    screens.standOpen();
    seatDockOn(agentChatUsesRuntime);
  }, [agentChatUsesRuntime, agentDockOpen, conversationComesBack, gitVaultPath, screens, seatDockOn]);

  /** Expanding INDEX retires the agent, or the map squeezes between two panels. */
  const handleIndexTabExpandFromAgent = useCallback(() => {
    if (agentDockOpen) hideTalk();
    handleIndexTabExpand();
  }, [agentDockOpen, handleIndexTabExpand, hideTalk]);

  const locale = useLocale();
  /** The first-run door's turn, pointed at the code: the project the map stands in, else the folder itself. */
  const analyzePrompt = useMemo(() => {
    const vaultPath = vaultHandle ? getTauriVaultRootPath(vaultHandle) ?? null : null;
    return buildFromCodePrompt(vaultPath && firstMapSource(vaultPath), vaultHandle?.name ?? null, vaultPath, locale);
  }, [vaultHandle, locale]);

  // One press sends: the panel holds the request through the download and connect, then sends it.
  const sendAnalyzeToAgent = useCallback(() => {
    setAgentOpeningRequest({ text: analyzePrompt, shown: firstMapShown(analyzePrompt), nonce: Date.now(), scopeKey: JSON.stringify([gitVaultPath, 'meaning']) });
    openVaultAgent();
  }, [analyzePrompt, firstMapShown, gitVaultPath, openVaultAgent, setAgentOpeningRequest]);

  // Publishes the dock width for floating map cards (`right-dock-reserve.ts`) and the top-centred
  // toaster (`app/globals.css`). It reads `chatWidth`, the state the dock draws from, because a
  // ResizeObserver missed the replacement node and left the variable unset.
  useEffect(() => {
    const root = document.documentElement;
    if (!agentDockOpen) {
      root.style.removeProperty(RIGHT_DOCK_WIDTH_VAR);
      return undefined;
    }
    root.style.setProperty(RIGHT_DOCK_WIDTH_VAR, `${Math.round(chatWidth.width)}px`);
    return () => {
      root.style.removeProperty(RIGHT_DOCK_WIDTH_VAR);
    };
  }, [agentDockOpen, chatWidth.width]);

  // The settings Agents section's "open a chat with this tool" names the runtime; the same door
  // opens it.
  const pendingAgentChatVaultRootRef = useRef<string | null>(null);
  useEffect(() => {
    const accept = (runtimeId: string | null, prompt: string | null, vaultRoot: string | null, mode: AgentChatIntentMode) => {
      const target = runtimeId ?? acpRuntime?.id ?? null;
      requestedAcpRuntimeRef.current = target;
      setAcpRuntimeId(target);
      giveHeldPromptBackRef.current(prompt);
      // Held until the dock mounts, or the panel never receives it.
      pendingAgentChatPromptRef.current = prompt;
      pendingAgentChatVaultRootRef.current = vaultRoot;
      pendingAgentChatModeRef.current = mode;
      setPendingAgentChatRuntimeId(target);
      return true;
    };
    const queued = consumeQueuedAgentChatIntent();
    // A request sent before this page mounted waited in the queue; it is taken in the same commit.
    if (queued) accept(queued.runtimeId, queued.prompt, queued.vaultRoot, queued.mode);
    return subscribeAgentChatIntent((runtimeId,prompt,vaultRoot,mode)=>{
      if(runtimeId===null&&!codingAgentReady&&vaultRoot===null)return false;
      return accept(runtimeId,prompt,vaultRoot,mode);
    });
  }, [acpRuntime?.id, codingAgentReady, giveHeldPromptBackRef, pendingAgentChatPromptRef, requestedAcpRuntimeRef, setAcpRuntimeId, setPendingAgentChatRuntimeId]);

  useEffect(() => {
    if (
      pendingAgentChatRuntimeId === undefined ||
      (pendingAgentChatRuntimeId !== null && acpRuntime?.id !== pendingAgentChatRuntimeId) ||
      !codingAgentReady ||
      !isHeldChatRequestForOpenFolder(pendingAgentChatVaultRootRef.current, gitVaultPath)
    ) {
      return;
    }
    agentDockTouchedRef.current = true;
    if (builtInAtWork) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the held request arrives from another screen, not from a press here
      openDockOn(false);
      return;
    }
    requestedAcpRuntimeRef.current = null;
    openCodingAgent();
    const delivery = heldChatDelivery(pendingAgentChatPromptRef.current, pendingAgentChatModeRef.current);
    pendingAgentChatPromptRef.current = null;
    pendingAgentChatVaultRootRef.current = null;
    pendingAgentChatModeRef.current = "send";
    if (delivery?.kind === "composer-draft") setVaultAgentPrefill({ text: delivery.text, nonce: Date.now() });
    else if (delivery) setAgentOpeningRequest({ text: delivery.text, shown: firstMapShown(delivery.text), nonce: Date.now(), scopeKey: JSON.stringify([gitVaultPath, 'meaning']) });
    setPendingAgentChatRuntimeId(undefined);
  }, [pendingAgentChatRuntimeId, acpRuntime?.id, builtInAtWork, codingAgentReady, openCodingAgent, openDockOn, gitVaultPath, firstMapShown, pendingAgentChatPromptRef, requestedAcpRuntimeRef, setAgentOpeningRequest, setVaultAgentPrefill, setPendingAgentChatRuntimeId, agentDockTouchedRef]);

  return {
    closeVaultAgent, showTalk, hideTalk, entries, hasEntered, enter, agentDockOpen, builtInAtWork, runtimeChatOpen, openVaultAgent, handleIndexTabExpandFromAgent,
    analyzePrompt, agentChatUsesRuntime, sendAnalyzeToAgent, askAgentAboutSelectedNode, askAgentAboutMissingName, keyChatOpen,
    vaultAgentScreenContext, askPrefill, businessFlowRequest,
    isLookingForAgent: acpRuntimesPending && !agentChatUsesRuntime && directProvider === null,
    conversationReturnedOnItsOwn, conversationPutAway, openCodingAgent, chooseAnswerer, answererFocus,
    directAnswerers, codingAgentAnswerers, directProvider, localEndpoint: directConnections.localEndpoint
  };
}
