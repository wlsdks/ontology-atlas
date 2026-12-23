import { useLocalVaultState } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import type { AutomationLane } from './automation-chain';

/**
 * The lane an address without one opens: the tab last chosen for this folder, or the lane the folder
 * has something for. A wiki, or sources for one, with no concept has nothing for the Ontology lane to run on.
 */
export function useAutomationLane(asked: AutomationLane | undefined): [AutomationLane, (lane: AutomationLane) => void] {
  const { handle, manifest } = useLocalVaultState('handle', 'manifest');
  const root = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const [chosen, choose] = useArrivalMemory<AutomationLane | null>(root && `${root}:automations-lane`, null);
  const { shape } = contentsOfFolder(manifest);
  return [asked ?? chosen ?? ((shape.wiki || shape.sources) && !shape.map ? 'documents' : 'ontology'), choose];
}
