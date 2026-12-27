import type { AgentChatIntentMode } from "@/shared/lib/agent-chat/agent-chat-intent";

const TRAILING_SEPARATORS = /[\\/]+$/;

/**
 * A request that names a folder waits until that folder is the one open, so a map still showing
 * the previous folder never takes it; a request that names none goes to whichever is open.
 */
export function isHeldChatRequestForOpenFolder(requestVaultRoot: string | null, openVaultPath: string | null): boolean {
  if (requestVaultRoot === null) return true;
  if (openVaultPath === null) return false;
  return requestVaultRoot.replace(TRAILING_SEPARATORS, "") === openVaultPath.replace(TRAILING_SEPARATORS, "");
}

export type HeldChatDelivery =
  | { kind: "opening-turn"; text: string }
  | { kind: "composer-draft"; text: string };

/**
 * Where a held request's words go once the dock opens: a `draft` only fills the input box, which
 * sends nothing until the person presses send; a `send` becomes the conversation's first turn. With
 * nobody ready every request is a draft: who answers it, and when, is the person's to decide by then.
 */
export function heldChatDelivery(prompt: string | null, mode: AgentChatIntentMode, canAnswer = true): HeldChatDelivery | null {
  if (!prompt) return null;
  return mode === "draft" || !canAnswer ? { kind: "composer-draft", text: prompt } : { kind: "opening-turn", text: prompt };
}
