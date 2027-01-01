import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { BuildFromCodeConfirmDialog, useBuildFromCode, type ProjectVaultLocation } from '@/features/first-run-starter';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { runningThings, subscribeRunning } from '@/shared/lib/navigation/running-things';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { FirstMapAsked } from '@/shared/lib/vault-folder/project-vault-dir';
import { useCodeProjectHandoff } from '@/widgets/new-folder';

/**
 * A code folder picked from the folder picker gets its map in `<project>/atlas`: the same confirm
 * as Build from code shows the path first. Create opens the new map, so the request to build it
 * reaches that map's conversation and no other folder's. Asked for by hand, no agent is named or sent
 * anything, and the map opens with the form for its first concept.
 */
export function PickedCodeProjectDialog() {
  const { pickedCodeProject, dismissPickedCodeProject, openRecent, handle } = useLocalVault('pickedCodeProject', 'handle');
  const navigate = useNavigate();
  const { agent, prepare, handoff: handToAgent } = useCodeProjectHandoff();
  /** Kept here: the question outlives the ask, which is answered as soon as it is read. */
  const [by, setBy] = useState<FirstMapAsked['by']>('agent');
  if (pickedCodeProject && pickedCodeProject.by !== by) setBy(pickedCodeProject.by);
  const endsTalk = useSyncExternalStore(subscribeRunning, () => runningThings().chats > 0, () => false);
  const build = useBuildFromCode({
    openRecord: openRecent,
    handoff: useCallback((location: ProjectVaultLocation) => {
      if (by === 'hand') return void navigate({ ...DESTINATION_ADDRESS.map, search: { create: 'concept' } });
      void navigate(DESTINATION_ADDRESS.map);
      handToAgent(location);
    }, [by, navigate, handToAgent]),
  });
  const { offerProject } = build;

  useEffect(() => {
    if (!pickedCodeProject) return;
    dismissPickedCodeProject();
    prepare();
    void offerProject(pickedCodeProject.project);
  }, [pickedCodeProject, dismissPickedCodeProject, prepare, offerProject]);

  // Asked from its own Map, it is open as it is already.
  const isOpen = handle !== null && build.location !== null && getTauriVaultRootPath(handle) === build.location.projectRoot;
  return <BuildFromCodeConfirmDialog build={build} offerOpenAsIs={!isOpen} agent={by === 'hand' ? null : agent} endsTalk={endsTalk} />;
}
