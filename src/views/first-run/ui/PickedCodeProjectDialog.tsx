import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { BuildFromCodeConfirmDialog, useBuildFromCode, type ProjectVaultLocation } from '@/features/first-run-starter';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useCodeProjectHandoff } from '@/widgets/new-folder';

/**
 * A code folder picked from the folder picker gets its map in `<project>/atlas`: the same confirm
 * as Build from code shows the path first. Create opens the new map, so the request to build it
 * reaches that map's conversation and no other folder's.
 */
export function PickedCodeProjectDialog() {
  const { pickedCodeProject, dismissPickedCodeProject, openRecent, handle } = useLocalVault('pickedCodeProject', 'handle');
  const navigate = useNavigate();
  const { agent, prepare, handoff: handToAgent } = useCodeProjectHandoff();
  const build = useBuildFromCode({
    openRecord: openRecent,
    handoff: useCallback((location: ProjectVaultLocation) => {
      void navigate(DESTINATION_ADDRESS.map);
      handToAgent(location);
    }, [navigate, handToAgent]),
  });
  const { offerProject } = build;

  useEffect(() => {
    if (!pickedCodeProject) return;
    dismissPickedCodeProject();
    prepare();
    void offerProject(pickedCodeProject);
  }, [pickedCodeProject, dismissPickedCodeProject, prepare, offerProject]);

  // Asked from its own Map, it is open as it is already.
  const isOpen = handle !== null && build.location !== null && getTauriVaultRootPath(handle) === build.location.projectRoot;
  return <BuildFromCodeConfirmDialog build={build} offerOpenAsIs={!isOpen} agent={agent} />;
}
