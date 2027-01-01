import { useCallback, useState } from 'react';
import { useTranslations } from 'use-intl';

import {
  buildClaudeMcpAddCommand,
  buildCodexConfigTomlTemplate,
  buildCodexMcpAddCommandTemplate,
  buildMcpConfigJson,
  buildVaultMcpEntry,
  shownVaultMcpEntry,
  useAgentServer,
  useLocalVault,
  type AgentClientId,
} from '@/entities/vault-session';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { openedProjectOf } from '@/shared/lib/vault-folder/project-vault-dir';

import { useToast } from '@/shared/ui';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';

import { isConnectedByCommand, type AgentClient, type McpFacts } from './agent-paths';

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
  const entry = status?.mcpJsonEntry ?? null;
  const { ensureAgentConfigs, disconnectMcpJson } = vault;
  const t = useTranslations('agents.mcp');
  const { show: showToast } = useToast();
  const failureSentence = useFailureSentence();
  const vaultPath = (vault.handle && getTauriVaultRootPath(vault.handle)) || null;
  const byCommand = isConnectedByCommand(vaultPath);
  const openedProject = vaultPath && openedProjectOf(vaultPath);

  const mcpFactsOf = useCallback(
    (client: AgentClient): Omit<McpFacts, 'agentPresent'> => ({
      path: client.files[0] ?? '',
      writable: WRITABLE_CLIENTS.has(client.id),
      byCommand: byCommand && WRITABLE_CLIENTS.has(client.id),
      file: !status
        ? null
        : client.id === 'claude-code'
          ? status.mcpJsonLinked ? 'linked' : fileState(status.mcpJson, status.mcpJsonValid, status.mcpJsonLacksEntry, Boolean(status.mcpJsonEntry))
          : client.id === 'codex'
            ? status.codexConfigLinked ? 'linked' : fileState(status.codexConfig, status.codexConfigValid, status.codexConfigLacksEntry, Boolean(status.codexRegisteredCommand))
            : null,
      folderOpen,
      server: server.pending ? 'pending' : server.launch ? 'ready' : 'missing',
    }),
    [byCommand, folderOpen, server.launch, server.pending, status],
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

  /** Takes this folder's entry out of `.mcp.json`, on one press as Connect wrote it, with its Undo. */
  const disconnect = useCallback(async () => {
    setFeedback((previous) => ({ ...previous, 'claude-code': 'busy' }));
    try {
      if (!entry) return;
      const undo = await disconnectMcpJson(entry.shown);
      // Another folder opened meanwhile: its screen says nothing of this one's file.
      if (!undo) return;
      const putBack = async () => {
        try {
          await undo();
          showToast(t('reconnected'), 'success');
        } catch (error) {
          showToast(failureSentence(error, t('undoFailed')).sentence, 'error');
        }
      };
      showToast(t(entry.alone ? 'disconnectedFile' : 'disconnected'), 'success', { label: t('undo'), onClick: () => void putBack() });
    } catch (error) {
      showToast(failureSentence(error, t('disconnectFailed')).sentence, 'error');
    } finally {
      setFeedback((previous) => ({ ...previous, 'claude-code': 'idle' }));
    }
  }, [disconnectMcpJson, entry, failureSentence, showToast, t]);

  const copy = useCallback(async (client: AgentClientId, text: string) => {
    const ok = await copyText(text);
    setFeedback((previous) => ({ ...previous, [client]: ok ? 'copied' : 'failed' }));
  }, []);

  /*
   * What Connect writes into the agent's file, and what each copy hands over: for a map inside a code
   * project the command that registers it with the agent, else one entry launching
   * the app's bundled server. Inside the folder it names the folder `.`; Cursor's and Antigravity's
   * files live elsewhere, so their entry carries the folder's absolute path where the app knows it.
   * All four name the project the app confirmed around the map, and none where it confirmed none.
   */
  const configTextOf = useCallback(
    (client: AgentClientId): string => {
      const name = vault.handle?.name ?? 'vault';
      if (vaultPath && byCommand && WRITABLE_CLIENTS.has(client)) {
        return client === 'codex'
          ? buildCodexMcpAddCommandTemplate(name, vaultPath, server.launch, openedProject)
          : buildClaudeMcpAddCommand(vaultPath, openedProject, server.launch);
      }
      if (client === 'codex') return buildCodexConfigTomlTemplate(name, '.', server.launch);
      // The file holds other servers: the one member to add among them, not a file inside a file.
      if (client === 'claude-code' && status?.mcpJsonLacksEntry) return buildVaultMcpEntry(server.launch);
      if (WRITABLE_CLIENTS.has(client)) return buildMcpConfigJson(name, '.', server.launch);
      return buildMcpConfigJson(name, vaultPath, server.launch, openedProject);
    },
    [byCommand, openedProject, server.launch, status, vault.handle, vaultPath],
  );

  /* A file that did not parse is another tool's or hand-edited: Atlas never overwrites it, it hands over a corrected copy. */
  const copyFix = useCallback((client: AgentClientId) => copy(client, configTextOf(client)), [copy, configTextOf]);
  const copyConfig = useCallback((client: AgentClientId) => copy(client, configTextOf(client)), [copy, configTextOf]);

  return {
    mcpFactsOf,
    feedback,
    connect,
    disconnect,
    copyFix,
    copyConfig,
    configTextOf,
    /** The entry `.mcp.json` holds now, as Disconnect takes it out; `edited` when Atlas would write another. */
    entryOnDisk: entry && { ...entry, edited: entry.shown !== shownVaultMcpEntry(server.launch) },
    /** Where the agent is started: the project this folder maps, or the folder itself; null for a project Atlas does not know. */
    startFolder: byCommand && !openedProject ? null : lastPart(byCommand ? openedProject : vaultPath) ?? vault.handle?.name ?? '',
    folderName: vault.handle?.name ?? null,
    handle: folderOpen ? vault.handle : null,
    lastReadAt: vault.lastLoadedAt,
    /** Reads the folder's files again, the connection files among them. */
    readAgain: vault.refresh,
    server,
  };
}

function lastPart(path: string | null): string | undefined {
  return path?.split(/[\\/]+/).filter(Boolean).at(-1);
}

function fileState(present: boolean, valid: boolean | undefined, lacksEntry: boolean | undefined, entryRead: boolean): McpFacts['file'] {
  if (lacksEntry) return 'noEntry';
  if (!present) return 'missing';
  if (valid !== false) return 'ready';
  return entryRead ? 'different' : 'invalid';
}
