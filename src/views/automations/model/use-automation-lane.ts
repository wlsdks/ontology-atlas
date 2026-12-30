import { useState } from 'react';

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
  const { manifest } = useLocalVaultState('manifest');
  const root = useOpenFolder();
  const [chosen, choose] = useArrivalMemory<AutomationLane | null>(root && `${root}:automations-lane`, null);
  const { shape } = contentsOfFolder(manifest);
  return [asked ?? chosen ?? ((shape.wiki || shape.sources) && !shape.map ? 'documents' : 'ontology'), choose];
}

/** The automation whose runs show in a lane: the one pressed here, else the one the address names, else the one left open there. */
export function useChosenAutomation(lane: AutomationLane, asked: string | undefined): [string | null, (id: string | null) => void] {
  const root = useOpenFolder();
  const [left, leave] = useArrivalMemory<string | null>(root && `${root}:automations-chosen:${lane}`, null);
  const [pressedIn, setPressedIn] = useState<AutomationLane | null>(null);
  const choose = (id: string | null) => {
    leave(id);
    setPressedIn(lane);
  };
  return [pressedIn === lane ? left : asked ?? left, choose];
}

function useOpenFolder(): string | null {
  const { handle } = useLocalVaultState('handle');
  return handle ? getTauriVaultRootPath(handle) ?? null : null;
}
