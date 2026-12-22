import type { RefObject } from "react";

import type { AgentChatIntentMode } from "@/shared/lib/agent-chat/agent-chat-intent";
import { useLeaving, useRequestGivenBack, useSayNotSent } from "@/widgets/acp-chat-panel";

import type { useAcpRuntimeController } from "./use-acp-runtime-controller";

type Controller = ReturnType<typeof useAcpRuntimeController>;

const NO_NAME = () => undefined;

/** Gives back what the map's conversations had yet to send as the map, or its folder, goes. */
export function useMapRequestsGivenBack({ vaultRoot, runtimeId, fixKey, request, setRequest }: {
  vaultRoot: string | null;
  /** Null while no agent is ready to take the request. */
  runtimeId: string | null;
  /** The conversation of the fix on screen, which keeps its own opening request until a map shows it again. */
  fixKey: string | null;
  request: Controller["agentOpeningRequest"];
  setRequest: Controller["setAgentOpeningRequest"];
}): void {
  useRequestGivenBack({
    vaultRoot,
    keepKey: vaultRoot && `map:${vaultRoot}:${runtimeId ?? ""}`,
    request,
    nameOf: ({ shown, text }) => shown ?? text,
    onGivenBack: (nonce) => setRequest((current) => (current?.nonce === nonce ? null : current)),
  });
  useRequestGivenBack({ vaultRoot, keepKey: fixKey, request: null, nameOf: NO_NAME });
}

/** The same for a request another screen sent here, held until its agent is found. */
export function useHeldPromptGivenBack({ held, promptRef, modeRef, nameOf }: {
  /** As last rendered; the refs are filled before that render. */
  held: boolean;
  promptRef: RefObject<string | null>;
  modeRef: RefObject<AgentChatIntentMode>;
  nameOf: (prompt: string) => string;
}): void {
  const sayNotSent = useSayNotSent();
  useLeaving(null, () => {
    if (held && promptRef.current && modeRef.current === "send") sayNotSent(nameOf(promptRef.current));
  });
}
