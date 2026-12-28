import { hasTalk } from "@/features/agent-talk";
import type { TalkRequest, TalkRuntime, TalkRuntimes } from "@/widgets/agent-talk-panel";
import { beforeAsked, detectAgentRuntimes, opensAsChat, signedInFirst, type AgentRuntimeStatus } from "@/shared/lib/agent-chat/agent-runtimes";
import { announceAgentRuntimesChanged, onAgentRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";
import { useChatWidth, useRememberedTool, withChatsHere } from "@/widgets/agent-talk-panel";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { useCallback, useEffect, useRef, useState } from "react";

const isAnyoneOut = (list: readonly AgentRuntimeStatus[] | null) => list?.some(({ state }) => state === "login-needed") ?? false;

export function useTalkRuntimes({ setTalkPanelOpen, vaultRoot, visits, isOnShow }: {
  setTalkPanelOpen: (open: boolean) => void;
  vaultRoot: string | null;
  /** The arrivals of a screen with the talk: each looks again for who can answer, and none looks before the first. */
  visits: number;
  isOnShow: boolean;
}): TalkRuntimes {
  const [agentRuntimes, setAgentRuntimes] = useState<TalkRuntime[]>([]);
  const knownRuntimesRef = useLatestRef(agentRuntimes);
  const [agentRuntimesPending, setAgentRuntimesPending] = useState(true);
  /** What each agent said of its sign-in when it was last asked; `null` before the first answer. */
  const lastTold = useRef<ReadonlyMap<string, AgentRuntimeStatus["state"]> | null>(null);
  const [isAnyoneSignedOut, setIsAnyoneSignedOut] = useState(false);
  const [agentRuntimeId, setAgentRuntimeId] = useState<string | null>(null);
  const [talkPresentationVisible, setTalkPresentationVisibleState] = useState(false);
  // Opening the presentation reports it visible and emits its first scene in one call; the map
  // reads this ref there, before the state renders.
  const talkPresentationVisibleRef = useRef(false);
  const setTalkPresentationVisible = useCallback((visible: boolean) => {
    talkPresentationVisibleRef.current = visible;
    setTalkPresentationVisibleState(visible);
  }, []);
  const [pendingAgentChatRuntimeId, setPendingAgentChatRuntimeId] = useState<
    string | null | undefined
  >(undefined);
  const requestedAgentRuntimeRef = useRef<string | null>(null);
  const [agentOpeningRequest, setAgentOpeningRequest] = useState<TalkRequest | null>(null);
  const pendingAgentChatPromptRef = useRef<string | null>(null);
  const [chatMounted, setChatMounted] = useState(false);
  /** The dock calls this once its width has stopped moving, so the start of a program never competes with the reflow. */
  const startTalk = useCallback(() => setTalkPanelOpen(true), [setTalkPanelOpen]);
  const chatWidth = useChatWidth();

  // What only the screen that went was waiting for goes with it.
  const wasOnShow = useRef(false);
  useEffect(() => {
    if (wasOnShow.current && !isOnShow) {
      requestedAgentRuntimeRef.current = null;
      pendingAgentChatPromptRef.current = null;
      setPendingAgentChatRuntimeId(undefined);
      setTalkPresentationVisible(false);
    }
    wasOnShow.current = isOnShow;
  }, [isOnShow, setTalkPresentationVisible]);

  useEffect(() => {
    if (visits === 0) return undefined;
    let cancelled = false;
    // A talk that stands keeps its agent through a check that gives no answer yet.
    let answering: ReadonlySet<string> = new Set(knownRuntimesRef.current.map((runtime) => runtime.id));
    /** A sign-in check that gave no answer hides neither an agent already here nor one a press asked for. */
    const answers = (runtime: AgentRuntimeStatus, signedIn: string | null) =>
      opensAsChat(runtime) ||
      (runtime.state === "login-unknown" &&
        (answering.has(runtime.id) || runtime.id === signedIn || runtime.id === requestedAgentRuntimeRef.current));
    const apply = (list: AgentRuntimeStatus[] | null, signedIn: string | null) => {
      if (cancelled) return;
      const usable = signedInFirst(list ?? [])
        .filter((runtime) =>
          answers(runtime, signedIn) &&
          runtime.verified &&
          hasTalk(runtime.id)
        )
        .map((runtime) => ({
          id: runtime.id,
          label: runtime.label,
          icon: runtime.icon,
          brandInk: runtime.brandInk,
        }));
      answering = new Set(usable.map((runtime) => runtime.id));
      setAgentRuntimes(usable);
      setAgentRuntimeId((current) => {
        const preferred = requestedAgentRuntimeRef.current ?? current;
        return preferred && usable.some((runtime) => runtime.id === preferred)
          ? preferred
          : (usable[0]?.id ?? null);
      });
    };
    /** Before the first answer an agent is only taken to be here, so no chat of it stands yet. */
    const chatsHere = (list: AgentRuntimeStatus[]) => withChatsHere(list, vaultRoot, lastTold.current === null ? new Set() : answering);
    const lookInFull = async (signedIn: string | null, force = false) => {
      const full = await detectAgentRuntimes({ probeLogin: true, force });
      const isOneOut = isAnyoneOut(full);
      apply(isOneOut ? await chatsHere(full!) : full, signedIn);
      if (cancelled) return;
      lastTold.current = new Map(full?.map(({ id, state }) => [id, state]));
      setIsAnyoneSignedOut(isOneOut);
    };
    void detectAgentRuntimes().then(async (fast) => {
      // This pass asks no sign-in, so its `login-unknown` says nothing yet. An agent is taken to answer only
      // until it was asked: found signed out, it does not show its chat on every next screen and lose it again.
      const told = lastTold.current;
      const found = told ? (fast ?? []).map((runtime) => (runtime.state === "login-unknown" ? { ...runtime, state: told.get(runtime.id) ?? runtime.state } : runtime)) : beforeAsked(fast ?? []);
      const here = isAnyoneOut(found) ? await chatsHere(found) : found;
      apply(here.filter((runtime) => runtime.state !== "login-unknown" || answering.has(runtime.id)), null);
      return lookInFull(null);
    }).finally(() => {
      if (!cancelled) setAgentRuntimesPending(false);
    });
    // A setup that ended ready asks again, so the dock waiting with no agent opens the chat.
    const stopListening = onAgentRuntimesChanged((signedIn) => {
      void lookInFull(signedIn, true);
    });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [visits, vaultRoot, knownRuntimesRef]);

  // Nothing tells Atlas of a sign-in made in a terminal, so coming back from there is when it looks, and only
  // while nobody answers: each look opens a shell. The pages' own docks hear of who was found.
  const isNobodyHere = isOnShow && !agentRuntimesPending && agentRuntimes.length === 0;
  useEffect(() => {
    if (!isNobodyHere) return undefined;
    let cancelled = false;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      void detectAgentRuntimes({ probeLogin: true }).then((full) => {
        const found = full?.find((runtime) => opensAsChat(runtime) && runtime.verified && hasTalk(runtime.id));
        if (found && !cancelled) announceAgentRuntimesChanged(found.id);
      });
    };
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [isNobodyHere]);

  const [seatedFolder, setSeatedFolder] = useState(vaultRoot);
  let runtimeIdHere = agentRuntimeId;
  let runtimesHere = agentRuntimes;
  if (seatedFolder !== vaultRoot) {
    setSeatedFolder(vaultRoot);
    // Whether a signed-out agent answers is each folder's own: nobody else takes the seat before that is known.
    if (isAnyoneSignedOut) {
      runtimesHere = [];
      setAgentRuntimes(runtimesHere);
      setAgentRuntimesPending(true);
    }
    if (seatedFolder !== null) {
      runtimeIdHere = runtimesHere[0]?.id ?? null;
      setAgentRuntimeId(runtimeIdHere);
      setAgentOpeningRequest(null);
      setChatMounted(false);
    }
  }

  const chooseAgentRuntime = useRememberedTool({
    vaultRoot,
    runtimes: runtimesHere,
    runtimeId: runtimeIdHere,
    setRuntimeId: setAgentRuntimeId,
    held: typeof pendingAgentChatRuntimeId === "string",
  });
  const agentRuntime = agentRuntimes.find((runtime) => runtime.id === agentRuntimeId) ?? null;

  return {
    agentRuntimes,
    agentRuntimesPending,
    agentRuntimeId,
    setAgentRuntimeId,
    chooseAgentRuntime,
    talkPresentationVisible,
    talkPresentationVisibleRef,
    setTalkPresentationVisible,
    pendingAgentChatRuntimeId,
    setPendingAgentChatRuntimeId,
    requestedAgentRuntimeRef,
    agentOpeningRequest,
    setAgentOpeningRequest,
    pendingAgentChatPromptRef,
    chatMounted,
    setChatMounted,
    startTalk,
    chatWidth,
    agentRuntime,
  };
}
