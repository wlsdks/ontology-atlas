import { useState } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';

import { landingTabOf, type AgentsTab } from '../lib/agents-tab-state';

/**
 * The open folder's landing tab, fixed once its config files are read: a Connect pressed on the
 * MCP tab writes `.mcp.json`, and the page must not then move itself to the chat agents. Another
 * folder reads its own landing again.
 */
export function useAgentsLanding(): AgentsTab {
  const vault = useLocalVaultState('agentConfigStatus', 'handle', 'status');
  const open = vault.status === 'loaded' && vault.handle !== null;
  const [fixed, setFixed] = useState<{ handle: FileSystemDirectoryHandle; tab: AgentsTab } | null>(null);
  if (!open || !vault.agentConfigStatus) return 'agents';
  if (fixed && fixed.handle === vault.handle) return fixed.tab;
  const tab = landingTabOf({ open, agentConfig: vault.agentConfigStatus });
  setFixed({ handle: vault.handle!, tab });
  return tab;
}
