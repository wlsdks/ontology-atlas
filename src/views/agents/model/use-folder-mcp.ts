import { useCallback, useState } from 'react';

import {
  buildCodexConfigTomlTemplate,
  buildMcpConfigJson,
  useAgentServer,
  useLocalVault,
  type AgentClientId,
} from '@/entities/vault-session';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import type { AgentClient, McpFacts } from './agent-paths';

export type ConnectFeedback = 'idle' | 'busy' | 'failed' | 'copied';

/** The files Atlas writes and reads back; the others are handed over as a config to paste. */
const WRITABLE_CLIENTS: ReadonlySet<AgentClientId> = new Set(['claude-code', 'codex']);

/**
 * The open folder's MCP side: which config each agent reads and whether, read back from disk, it
 * holds the entry, and the existing write (`ensureAgentConfigs`) one press runs. That write reloads
 * the folder, so the lane follows the file on disk, never a note that a write was attempted.
 */
export function useFolderMcp() {
  const vault = useLocalVault('agentConfigStatus', 'handle', 'status', 'lastLoadedAt');
  const server = useAgentServer();
  const [feedback, setFeedback] = useState<Partial<Record<AgentClientId, ConnectFeedback>>>({});
  const folderOpen = vault.status === 'loaded' && vault.handle !== null;
  const status = vault.agentConfigStatus;
  const { ensureAgentConfigs } = vault;

  const mcpFactsOf = useCallback(
    (client: AgentClient): Omit<McpFacts, 'agentPresent'> => ({
      path: client.files[0] ?? '',
      writable: WRITABLE_CLIENTS.has(client.id),
      file: !status
        ? null
        : client.id === 'claude-code'
          ? fileState(status.mcpJson, status.mcpJsonValid)
          : client.id === 'codex'
            ? fileState(status.codexConfig, status.codexConfigValid)
            : null,
      folderOpen,
      server: server.pending ? 'pending' : server.launch ? 'ready' : 'missing',
    }),
    [folderOpen, server.launch, server.pending, status],
  );

  const connect = useCallback(
    async (client: AgentClientId) => {
      setFeedback((previous) => ({ ...previous, [client]: 'busy' }));
      try {
        await ensureAgentConfigs(client);
        setFeedback((previous) => ({ ...previous, [client]: 'idle' }));
      } catch (error) {
        console.error('Writing the agent config failed', error);
        setFeedback((previous) => ({ ...previous, [client]: 'failed' }));
      }
    },
    [ensureAgentConfigs],
  );

  const copy = useCallback(async (client: AgentClientId, text: string) => {
    const ok = await copyText(text);
    setFeedback((previous) => ({ ...previous, [client]: ok ? 'copied' : 'failed' }));
  }, []);

  /* A file that did not parse is another tool's or hand-edited: Atlas never overwrites it, it hands over a corrected copy. */
  const copyFix = useCallback(
    (client: AgentClientId) => {
      const name = vault.handle?.name ?? 'vault';
      return copy(client, client === 'codex' ? buildCodexConfigTomlTemplate(name, '.') : buildMcpConfigJson(name, '.'));
    },
    [copy, vault.handle],
  );

  /* Cursor's and Antigravity's file: the folder's entry with its absolute path where the app knows it. */
  const copyConfig = useCallback(
    (client: AgentClientId) => {
      const handle = vault.handle;
      return copy(client, buildMcpConfigJson(handle?.name ?? 'vault', handle ? (getTauriVaultRootPath(handle) ?? null) : null));
    },
    [copy, vault.handle],
  );

  return {
    mcpFactsOf,
    feedback,
    connect,
    copyFix,
    copyConfig,
    folderName: vault.handle?.name ?? null,
    handle: folderOpen ? vault.handle : null,
    lastReadAt: vault.lastLoadedAt,
    server,
  };
}

function fileState(present: boolean | undefined, valid: boolean | undefined): McpFacts['file'] {
  if (!present) return 'missing';
  return valid === false ? 'invalid' : 'ready';
}
