import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { ApplyHeldArgs, ApplyHeldReply, ToolsCloseArgs } from './agent-turn-protocol';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * The API-key agent's tools are the bundled MCP server's, run by the app for each conversation
 * (`src-tauri/crates/vault-agent/src/vault_agent_tools.rs`). The app keeps the exact arguments of every write the
 * card holds, so Apply names one by its id and the app sends what it kept. A browser has no app,
 * so every function here answers null there.
 */

/** `agent` is the provider, which the server stamps on what it writes as `created_by: agent:<provider>`. */
export async function applyHeldWrite(args: ApplyHeldArgs): Promise<ApplyHeldReply | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const held: ApplyHeldArgs = { vaultPath: args.vaultPath, conversationId: args.conversationId, heldId: args.heldId, agent: args.agent };
  return invoke<ApplyHeldReply>('vault_agent_apply_held', held);
}

/** Ends the conversation's server: the child is killed and the app forgets its replies and held writes. */
export async function closeVaultAgentTools(conversationId: string): Promise<void> {
  const invoke = nativeInvoke();
  const closing: ToolsCloseArgs = { conversationId };
  if (invoke) await invoke('vault_agent_tools_close', closing).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
}
