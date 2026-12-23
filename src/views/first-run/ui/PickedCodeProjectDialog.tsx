import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { BuildFromCodeConfirmDialog, useBuildFromCode, type ProjectVaultLocation } from '@/features/first-run-starter';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useCodeProjectHandoff } from '@/widgets/new-folder';

/**
 * A code folder picked from the folder picker gets its map in `<project>/atlas`: the same confirm
 * as Build from code shows the path first. Create opens the new map, so the request to build it
 * reaches that map's conversation and no other folder's.
 */
export function PickedCodeProjectDialog() {
  const { pickedCodeProject, dismissPickedCodeProject, openRecent } = useLocalVault('pickedCodeProject');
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

  return <BuildFromCodeConfirmDialog build={build} offerOpenAsIs agent={agent} />;
}
