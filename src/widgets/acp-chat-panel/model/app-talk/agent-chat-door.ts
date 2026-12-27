/**
 * One door to the chat window, so the coding agent (ACP) and the API-key branch can never both be
 * open. The coding agent owns it when available (folder tools, the user's subscription); otherwise
 * the key branch. A URL "ask about this" follows the same rules, or a chip and a node open
 * different windows.
 */

import type { PreparedRequest } from "@/shared/lib/agent-chat/message-box";

export interface VaultAgentPrefill extends PreparedRequest {
  context?: { label: string; title: string; vaultPath: string | null };
}

export interface AgentChatDoorInput {
  hasRuntime: boolean;
  runtimeOpen: boolean;
  keyOpen: boolean;
  hasAskIntent: boolean;
}

export interface AgentChatDoor {
  runtime: boolean;
  key: boolean;
  open: boolean;
}

export function agentChatDoor({
  hasRuntime,
  runtimeOpen,
  keyOpen,
  hasAskIntent,
}: AgentChatDoorInput): AgentChatDoor {
  const runtime = hasRuntime && (runtimeOpen || hasAskIntent);
  const key = !runtime && (keyOpen || hasAskIntent);
  return { runtime, key, open: runtime || key };
}

/**
 * The key branch keeps the window only while no coding agent answers. Opened before detection found
 * one, it hands the window over; kept, it would show its connect choices beside a ready agent.
 */
export function keyBranchYieldsToRuntime(input: AgentChatDoorInput): boolean {
  return input.hasRuntime && agentChatDoor(input).key;
}
