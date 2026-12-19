import { isGuardedRuntime, type InvestigationSendGuard } from "@/features/acp-session";
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { detectAcpRuntimes } from "@/shared/lib/agent-chat/tauri-acp";
import { keptAwayRuntimeId, useChatWidth, useRememberedTool } from "@/widgets/acp-chat-panel";
import { useCallback, useEffect, useRef, useState } from "react";
import { afterDelay, type CancelDelay } from "@/shared/lib/scheduling/sleep";

const ACP_SESSION_START_AFTER_REFLOW_MS = 240;

export function useAcpRuntimeController(setAcpChatOpen: (open: boolean) => void, vaultRoot: string | null) {
  const [acpRuntimes, setAcpRuntimes] = useState<
    Array<{ id: string; label: string; icon: string | null; brandInk: string | null }>
  >([]);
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
  const acpSessionStartTimerRef = useRef<CancelDelay | null>(null);
  const cancelAcpSessionStart = useCallback(() => {
    if (acpSessionStartTimerRef.current === null) return;
    acpSessionStartTimerRef.current?.();
    acpSessionStartTimerRef.current = null;
  }, []);
  const scheduleAcpSessionStart = useCallback(() => {
    cancelAcpSessionStart();
    // Lets the dock reflow and camera spring land before ACP boot competes for WebKit's main
    // thread.
    acpSessionStartTimerRef.current = afterDelay(() => {
      acpSessionStartTimerRef.current = null;
      setAcpChatOpen(true);
    }, ACP_SESSION_START_AFTER_REFLOW_MS);
  }, [cancelAcpSessionStart, setAcpChatOpen]);
  useEffect(() => cancelAcpSessionStart, [cancelAcpSessionStart]);
  const chatWidth = useChatWidth();

  useEffect(() => {
    let cancelled = false;
    const apply = (list: Awaited<ReturnType<typeof detectAcpRuntimes>>) => {
      if (cancelled) return;
      const usable = (list ?? [])
        .filter((runtime) =>
          runtime.state === "ready" &&
          runtime.verified &&
          isGuardedRuntime(runtime.id, runtime.isolated)
        )
        .map((runtime) => ({
          id: runtime.id,
          label: runtime.label,
          icon: runtime.icon,
          brandInk: runtime.brandInk,
        }));
      setAcpRuntimes(usable);
      setAcpRuntimeId((current) => {
        const preferred = requestedAcpRuntimeRef.current ?? current ?? keptAwayRuntimeId();
        return preferred && usable.some((runtime) => runtime.id === preferred)
          ? preferred
          : (usable[0]?.id ?? null);
      });
    };
    void detectAcpRuntimes().then((fast) => {
      apply(fast);
      void detectAcpRuntimes({ probeLogin: true }).then(apply);
    });
    return () => {
      cancelled = true;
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
    cancelAcpSessionStart,
    scheduleAcpSessionStart,
    chatWidth,
    acpRuntime,
  };
}
