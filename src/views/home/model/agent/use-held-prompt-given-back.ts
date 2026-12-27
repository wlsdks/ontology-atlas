import type { RefObject } from "react";

import { queueAgentChatIntent, type AgentChatIntentMode } from "@/shared/lib/agent-chat/agent-chat-intent";
import { useLeaving, useSayNotSent } from "@/widgets/agent-talk-panel";

/**
 * Gives back, as the map goes, a request another screen sent here and that waits for its agent to be
 * found: one to be sent is named, and one for the box waits for the next map. Returns what gives it back before that: `next` is the request that takes its place, or null when none does.
 */
export function useHeldPromptGivenBack({ held, promptRef, modeRef, vaultRootRef, nameOf }: {
  /** As last rendered; the refs are filled before that render. */
  held: boolean;
  promptRef: RefObject<string | null>;
  modeRef: RefObject<AgentChatIntentMode>;
  vaultRootRef: RefObject<string | null>;
  nameOf: (prompt: string) => string;
}): (next: string | null) => void {
  const sayNotSent = useSayNotSent();
  useLeaving(null, () => {
    if (!held || !promptRef.current) return;
    if (modeRef.current === "send") sayNotSent(nameOf(promptRef.current));
    else queueAgentChatIntent(null, promptRef.current, vaultRootRef.current, "draft");
  });
  return (next) => {
    const waiting = modeRef.current === "send" ? promptRef.current : null;
    promptRef.current = null;
    if (waiting && waiting !== next) sayNotSent(nameOf(waiting), next ? "replaced" : "alone");
  };
}
