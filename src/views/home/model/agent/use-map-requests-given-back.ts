import type { RefObject } from "react";

import type { AgentChatIntentMode } from "@/shared/lib/agent-chat/agent-chat-intent";
import { useLeaving, useRequestGivenBack, useSayNotSent } from "@/widgets/acp-chat-panel";

import type { useAcpRuntimeController } from "./use-acp-runtime-controller";

type Controller = ReturnType<typeof useAcpRuntimeController>;

const NO_NAME = () => undefined;

/** Gives back what the map's conversations had yet to send as the map or its folder goes, or as a fix takes the dock. */
export function useMapRequestsGivenBack({ vaultRoot, runtimeId, checkKey = null, checkLabel = null, fixKey, request, setRequest, onCheckGivenBack }: {
  vaultRoot: string | null;
  /** Null while no agent is ready to take the request. */
  runtimeId: string | null;
  /** The conversation of a question asked from the check of missing parts, while the map has one. */
  checkKey?: string | null;
  /** What that question is about: its text opens with an instruction the person did not write. */
  checkLabel?: string | null;
  /** The conversation of the fix on screen, which keeps its own opening request until a map shows it again. */
  fixKey: string | null;
  request: Controller["agentOpeningRequest"];
  setRequest: Controller["setAgentOpeningRequest"];
  onCheckGivenBack?: (nonce: number) => void;
}): void {
  useRequestGivenBack({
    vaultRoot,
    keepKey: checkKey ?? (vaultRoot && `map:${vaultRoot}:${runtimeId ?? ""}`),
    request: fixKey === null ? request : null,
    nameOf: ({ shown, text }) => shown ?? (checkKey === null ? null : checkLabel) ?? text,
    onGivenBack: (nonce) => {
      setRequest((current) => (current?.nonce === nonce ? null : current));
      if (checkKey !== null) onCheckGivenBack?.(nonce);
    },
  });
  useRequestGivenBack({ vaultRoot, keepKey: fixKey, request: null, nameOf: NO_NAME });
}

/**
 * The same for a request another screen sent here, held until its agent is found. Returns what gives
 * it back before that: `next` is the request that takes its place, or null when none does.
 */
export function useHeldPromptGivenBack({ held, promptRef, modeRef, nameOf }: {
  /** As last rendered; the refs are filled before that render. */
  held: boolean;
  promptRef: RefObject<string | null>;
  modeRef: RefObject<AgentChatIntentMode>;
  nameOf: (prompt: string) => string;
}): (next: string | null) => void {
  const sayNotSent = useSayNotSent();
  useLeaving(null, () => {
    if (held && promptRef.current && modeRef.current === "send") sayNotSent(nameOf(promptRef.current));
  });
  return (next) => {
    const waiting = modeRef.current === "send" ? promptRef.current : null;
    promptRef.current = null;
    if (waiting && waiting !== next) sayNotSent(nameOf(waiting), next ? "replaced" : "alone");
  };
}
