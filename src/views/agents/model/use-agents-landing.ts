import { useCallback, useState } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { landingTabOf, type AgentsTab } from '../lib/agents-tab-state';
import { projectConnectedByCommand } from './agent-paths';

/**
 * The open folder's landing tab, fixed once its config files are read: a Connect pressed on the
 * MCP tab writes `.mcp.json`, and the page must not then move itself to the chat agents. Another
 * folder reads its own landing again. A tab the person chose in this run comes first, so a trip to the
 * map and back finds the tab they left.
 */
export function useAgentsLanding(): { landing: AgentsTab; remember: (tab: AgentsTab) => void } {
  const vault = useLocalVaultState('agentConfigStatus', 'handle', 'status');
  const folder = vault.handle ? (getTauriVaultRootPath(vault.handle) ?? vault.handle.name) : '';
  const remember = useCallback((tab: AgentsTab) => writeArrivalMemory(`${folder}:agents-tab`, tab), [folder]);
  return { landing: useLandingTab(vault, folder), remember };
}

function useLandingTab(vault: Pick<ReturnType<typeof useLocalVaultState>, 'agentConfigStatus' | 'handle' | 'status'>, folder: string): AgentsTab {
  const open = vault.status === 'loaded' && vault.handle !== null;
  const [fixed, setFixed] = useState<{ handle: FileSystemDirectoryHandle; tab: AgentsTab } | null>(null);
  if (!open) return 'agents';
  if (fixed && fixed.handle === vault.handle) return fixed.tab;
  const last = readArrivalMemory<AgentsTab>(`${folder}:agents-tab`);
  if (!last && !vault.agentConfigStatus) return 'agents';
  const tab = last ?? landingTabOf({ open, byCommand: projectConnectedByCommand(getTauriVaultRootPath(vault.handle!)) !== null, agentConfig: vault.agentConfigStatus });
  setFixed({ handle: vault.handle!, tab });
  return tab;
}
