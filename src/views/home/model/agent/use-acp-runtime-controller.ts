import { isGuardedRuntime, type InvestigationSendGuard } from "@/features/acp-session";
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { detectAcpRuntimes, type AcpRuntimeStatus } from "@/shared/lib/agent-chat/tauri-acp";
import { onAcpRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";
import { keptAwayRuntimeId, useChatWidth, useRememberedTool } from "@/widgets/acp-chat-panel";
import { useCallback, useEffect, useRef, useState } from "react";

export function useAcpRuntimeController(setAcpChatOpen: (open: boolean) => void, vaultRoot: string | null) {
  const [acpRuntimes, setAcpRuntimes] = useState<
    Array<{ id: string; label: string; icon: string | null; brandInk: string | null }>
  >([]);
  /** Until the first sign-in check answers, no agent here does not mean no agent. */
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
  const [agentOpeningRequest, setAgentOpeningRequest] = useState<{
    text: string;
    /** The transcript's one line for an instruction the app wrote. */
    shown?: string;
    nonce: number;
    scopeKey?: string;
    investigation?: InvestigationSendGuard;
  } | null>(null);
  const [investigationBasis, setInvestigationBasis] = useState<{nonce:number;vaultPath:string;text:string;snapshot:GrayAreaSnapshot;projectUid:string;sourceRoot?:string;label?:string}|null>(null);
  const pendingAgentChatPromptRef = useRef<string | null>(null);
  const [chatMounted, setChatMounted] = useState(false);
  /** The dock calls this once its width has stopped moving, so ACP boot never competes with the reflow. */
  const startAcpSession = useCallback(() => setAcpChatOpen(true), [setAcpChatOpen]);
  const chatWidth = useChatWidth();

  useEffect(() => {
    let cancelled = false;
    let answering: ReadonlySet<string> = new Set();
    /** A sign-in check that gave no answer hides neither an agent already here nor one a press asked for. */
    const answers = (runtime: AcpRuntimeStatus, signedIn: string | null) =>
      runtime.state === "ready" ||
      (runtime.state === "login-unknown" &&
        (answering.has(runtime.id) || runtime.id === signedIn || runtime.id === requestedAcpRuntimeRef.current));
    const apply = (list: AcpRuntimeStatus[] | null, signedIn: string | null) => {
      if (cancelled) return;
      const usable = (list ?? [])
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
        const preferred = requestedAcpRuntimeRef.current ?? current ?? keptAwayRuntimeId();
        return preferred && usable.some((runtime) => runtime.id === preferred)
          ? preferred
          : (usable[0]?.id ?? null);
      });
    };
    void detectAcpRuntimes().then((fast) => {
      // This pass asks no sign-in, so its `login-unknown` says nothing yet.
      apply((fast ?? []).filter((runtime) => runtime.state !== "login-unknown"), null);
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
  }, []);

  const chooseAcpRuntime = useRememberedTool({
    vaultRoot,
    runtimes: acpRuntimes,
    runtimeId: acpRuntimeId,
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
    investigationBasis,
    setInvestigationBasis,
    pendingAgentChatPromptRef,
    chatMounted,
    setChatMounted,
    startAcpSession,
    chatWidth,
    acpRuntime,
  };
}
