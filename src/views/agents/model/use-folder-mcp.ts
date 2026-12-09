import { useCallback, useState } from 'react';

import {
  buildCodexConfigTomlTemplate,
  buildMcpConfigJson,
  useAgentServer,
  useLocalVault,
  type AgentClientId,
} from '@/entities/vault-session';
import { copyText } from '@/shared/lib/clipboard/copy-text';

import type { AgentClient, McpFacts } from './agent-paths';

export type ConnectFeedback = 'idle' | 'busy' | 'failed' | 'copied';

/**
 * The open folder's MCP side: which config each agent reads and whether it holds the entry, and
 * the existing write (`ensureAgentConfigs`) one press runs. Only `.mcp.json` and
 * `.codex/config.toml` are read back; a write to the other two files is known only once made here.
 */
export function useFolderMcp() {
  const vault = useLocalVault('agentConfigStatus', 'handle', 'status', 'lastLoadedAt');
  const server = useAgentServer();
  const [wrote, setWrote] = useState<ReadonlySet<AgentClientId>>(() => new Set());
  const [feedback, setFeedback] = useState<Partial<Record<AgentClientId, ConnectFeedback>>>({});
  const folderOpen = vault.status === 'loaded' && vault.handle !== null;
  const status = vault.agentConfigStatus;
  const { ensureAgentConfigs } = vault;

  const mcpFactsOf = useCallback(
    (client: AgentClient): McpFacts => ({
      path: client.files[0] ?? '',
      file: !status
        ? null
        : client.id === 'claude-code'
          ? fileState(status.mcpJson, status.mcpJsonValid)
          : client.id === 'codex'
            ? fileState(status.codexConfig, status.codexConfigValid)
            : null,
      wroteHere: wrote.has(client.id),
      folderOpen,
      server: server.pending ? 'pending' : server.launch ? 'ready' : 'missing',
    }),
    [folderOpen, server.launch, server.pending, status, wrote],
  );

  const connect = useCallback(
    async (client: AgentClientId) => {
      setFeedback((previous) => ({ ...previous, [client]: 'busy' }));
      try {
        await ensureAgentConfigs(client);
        setWrote((previous) => new Set(previous).add(client));
        setFeedback((previous) => ({ ...previous, [client]: 'idle' }));
      } catch (error) {
        console.error('Writing the agent config failed', error);
        setFeedback((previous) => ({ ...previous, [client]: 'failed' }));
      }
    },
    [ensureAgentConfigs],
  );

  /* A file that did not parse is another tool's or hand-edited: Atlas never overwrites it, it hands over a corrected copy. */
  const copyFix = useCallback(
    async (client: AgentClientId) => {
      const name = vault.handle?.name ?? 'vault';
      const ok = await copyText(client === 'codex' ? buildCodexConfigTomlTemplate(name, '.') : buildMcpConfigJson(name, '.'));
      setFeedback((previous) => ({ ...previous, [client]: ok ? 'copied' : 'failed' }));
    },
    [vault.handle],
  );

  return {
    mcpFactsOf,
    feedback,
    connect,
    copyFix,
    folderOpen,
    folderName: vault.handle?.name ?? null,
    handle: folderOpen ? vault.handle : null,
    lastReadAt: vault.lastLoadedAt,
    server,
    syncWithDisk: vault.syncWithDisk,
  };
}

function fileState(present: boolean | undefined, valid: boolean | undefined): McpFacts['file'] {
  if (!present) return 'missing';
  return valid === false ? 'invalid' : 'ready';
}
