import { useCallback, useState } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import type { AgentsTab } from '../lib/agents-tab-state';

/**
 * Where a plain `/agents/` arrival lands: on the tab the person chose last for this folder in this
 * run, else on the agents. It stands still while the page is open, or a chosen tab would leave the address.
 */
export function useAgentsLanding(): { landing: AgentsTab; remember: (tab: AgentsTab) => void } {
  const { handle } = useLocalVaultState('handle');
  const key = `${handle ? (getTauriVaultRootPath(handle) ?? handle.name) : ''}:agents-tab`;
  const remember = useCallback((tab: AgentsTab) => writeArrivalMemory(key, tab), [key]);
  const [arrival, setArrival] = useState(() => arrivalOf(key));
  if (arrival.key === key) return { landing: arrival.tab, remember };
  const next = arrivalOf(key);
  setArrival(next);
  return { landing: next.tab, remember };
}

const arrivalOf = (key: string) => ({ key, tab: readArrivalMemory<AgentsTab>(key) ?? 'agents' });
