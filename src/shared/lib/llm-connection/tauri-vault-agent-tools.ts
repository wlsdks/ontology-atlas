import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/**
 * The API-key agent's tools are the bundled MCP server's, asked through the installed app
 * (`src-tauri/src/vault_agent_tools.rs`). The app owns the allowlist, the child process and the
 * cut of each reply; a browser has none of them, so every function here answers null there.
 */

export interface VaultAgentTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The server's own `readOnlyHint`. */
  readOnly: boolean;
  /** The tool takes `confirm`, so `confirm: false` answers with what it would do. */
  previews: boolean;
}

export interface VaultAgentToolReply {
  /** Exactly what goes back to the model, already cut to the app's limit. */
  text: string;
  isError: boolean;
  fullChars: number;
  truncated: boolean;
}

export async function listVaultAgentTools(): Promise<VaultAgentTool[] | null> {
  const invoke = nativeInvoke();
  return invoke ? invoke<VaultAgentTool[]>('vault_agent_tools') : null;
}

export async function callVaultAgentTool(args: {
  vaultPath: string;
  conversationId: string;
  name: string;
  arguments: Record<string, unknown>;
  /** The provider, which the server stamps on what it writes as `created_by: agent:<provider>`. */
  agent: string;
}): Promise<VaultAgentToolReply | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<VaultAgentToolReply>('vault_agent_tool_call', {
    vaultPath: args.vaultPath,
    conversationId: args.conversationId,
    name: args.name,
    arguments: args.arguments,
    agent: args.agent,
  });
}

/** Ends the conversation's server: the child is killed and the app forgets its replies. */
export async function closeVaultAgentTools(conversationId: string): Promise<void> {
  const invoke = nativeInvoke();
  if (invoke) await invoke('vault_agent_tools_close', { conversationId }).catch(() => undefined);
}
