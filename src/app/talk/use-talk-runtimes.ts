import { isGuardedRuntime } from "@/features/acp-session";
import type { TalkRequest, TalkRuntime, TalkRuntimes } from "@/widgets/acp-chat-panel";
import { beforeAsked, detectAcpRuntimes, opensAsChat, signedInFirst, type AcpRuntimeStatus } from "@/shared/lib/agent-chat/tauri-acp";
import { onAcpRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";
import { useChatWidth, useRememberedTool } from "@/widgets/acp-chat-panel";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { useCallback, useEffect, useRef, useState } from "react";

export function useTalkRuntimes({ setAcpChatOpen, vaultRoot, visits, isOnShow }: {
  setAcpChatOpen: (open: boolean) => void;
  vaultRoot: string | null;
  /** The arrivals of a screen with the talk: each looks again for who can answer, and none looks before the first. */
  visits: number;
  isOnShow: boolean;
}): TalkRuntimes {
  const [acpRuntimes, setAcpRuntimes] = useState<TalkRuntime[]>([]);
  const knownRuntimesRef = useLatestRef(acpRuntimes);
  const [acpRuntimesPending, setAcpRuntimesPending] = useState(true);
  const [acpRuntimeId, setAcpRuntimeId] = useState<string | null>(null);
  const [acpPresentationVisible, setAcpPresentationVisibleState] = useState(false);
  // Opening the presentation reports it visible and emits its first scene in one call; the map
  // reads this ref there, before the state renders.
  const acpPresentationVisibleRef = useRef(false);
  const setAcpPresentationVisible = useCallback((visible: boolean) => {
    acpPresentationVisibleRef.current = visible;
    setAcpPresentationVisibleState(visible);
  }, []);
  const [pendingAgentChatRuntimeId, setPendingAgentChatRuntimeId] = useState<
    string | null | undefined
  >(undefined);
  const requestedAcpRuntimeRef = useRef<string | null>(null);
  const [agentOpeningRequest, setAgentOpeningRequest] = useState<TalkRequest | null>(null);
  const pendingAgentChatPromptRef = useRef<string | null>(null);
  const [chatMounted, setChatMounted] = useState(false);
  /** The dock calls this once its width has stopped moving, so ACP boot never competes with the reflow. */
  const startAcpSession = useCallback(() => setAcpChatOpen(true), [setAcpChatOpen]);
  const chatWidth = useChatWidth();

  // What only the screen that went was waiting for goes with it.
  const wasOnShow = useRef(false);
  useEffect(() => {
    if (wasOnShow.current && !isOnShow) {
      requestedAcpRuntimeRef.current = null;
      pendingAgentChatPromptRef.current = null;
      setPendingAgentChatRuntimeId(undefined);
      setAcpPresentationVisible(false);
    }
    wasOnShow.current = isOnShow;
  }, [isOnShow, setAcpPresentationVisible]);

  useEffect(() => {
    if (visits === 0) return undefined;
    let cancelled = false;
    // A talk that stands keeps its agent through a check that gives no answer yet.
    let answering: ReadonlySet<string> = new Set(knownRuntimesRef.current.map((runtime) => runtime.id));
    /** A sign-in check that gave no answer hides neither an agent already here nor one a press asked for. */
    const answers = (runtime: AcpRuntimeStatus, signedIn: string | null) =>
      opensAsChat(runtime) ||
      (runtime.state === "login-unknown" &&
        (answering.has(runtime.id) || runtime.id === signedIn || runtime.id === requestedAcpRuntimeRef.current));
    const apply = (list: AcpRuntimeStatus[] | null, signedIn: string | null) => {
      if (cancelled) return;
      const usable = signedInFirst(list ?? [])
        .filter((runtime) =>
          answers(runtime, signedIn) &&
          runtime.verified &&
          isGuardedRuntime(runtime.id, runtime.isolated)
        )
        .map((runtime) => ({
          id: runtime.id,
          label: runtime.label,
          icon: runtime.icon,
          brandInk: runtime.brandInk,
        }));
      answering = new Set(usable.map((runtime) => runtime.id));
      setAcpRuntimes(usable);
      setAcpRuntimeId((current) => {
        const preferred = requestedAcpRuntimeRef.current ?? current;
        return preferred && usable.some((runtime) => runtime.id === preferred)
          ? preferred
          : (usable[0]?.id ?? null);
      });
    };
    void detectAcpRuntimes().then((fast) => {
      // This pass asks no sign-in, so its `login-unknown` says nothing yet.
      apply(beforeAsked(fast ?? []).filter((runtime) => runtime.state !== "login-unknown" || answering.has(runtime.id)), null);
      return detectAcpRuntimes({ probeLogin: true }).then((full) => apply(full, null));
    }).finally(() => {
      if (!cancelled) setAcpRuntimesPending(false);
    });
    // A setup that ended ready asks again, so the dock waiting with no agent opens the chat.
    const stopListening = onAcpRuntimesChanged((signedIn) => {
      void detectAcpRuntimes({ probeLogin: true, force: true }).then((full) => apply(full, signedIn));
    });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [visits, knownRuntimesRef]);

  const [seatedFolder, setSeatedFolder] = useState(vaultRoot);
  let runtimeIdHere = acpRuntimeId;
  if (seatedFolder !== vaultRoot) {
    setSeatedFolder(vaultRoot);
    if (seatedFolder !== null) {
      runtimeIdHere = acpRuntimes[0]?.id ?? null;
      setAcpRuntimeId(runtimeIdHere);
      setAgentOpeningRequest(null);
      setChatMounted(false);
    }
  }

  const chooseAcpRuntime = useRememberedTool({
    vaultRoot,
    runtimes: acpRuntimes,
    runtimeId: runtimeIdHere,
    setRuntimeId: setAcpRuntimeId,
    held: typeof pendingAgentChatRuntimeId === "string",
  });
  const acpRuntime = acpRuntimes.find((runtime) => runtime.id === acpRuntimeId) ?? null;

  return {
    acpRuntimes,
    acpRuntimesPending,
    acpRuntimeId,
    setAcpRuntimeId,
    chooseAcpRuntime,
    acpPresentationVisible,
    acpPresentationVisibleRef,
    setAcpPresentationVisible,
    pendingAgentChatRuntimeId,
    setPendingAgentChatRuntimeId,
    requestedAcpRuntimeRef,
    agentOpeningRequest,
    setAgentOpeningRequest,
    pendingAgentChatPromptRef,
    chatMounted,
    setChatMounted,
    startAcpSession,
    chatWidth,
    acpRuntime,
  };
}
