import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect } from 'react';

import { CURRENT_LOCAL_FS_HANDLE_ID } from '@/entities/local-fs-handle';
import { useLocalVault } from '@/entities/vault-session';
import { BuildFromCodeConfirmDialog, useBuildFromCode, type ProjectVaultLocation } from '@/features/first-run-starter';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';

import { useCodeProjectHandoff } from '../model/use-code-project-handoff';

/**
 * A code folder picked from the folder picker gets its map in `<project>/atlas`: the same confirm
 * as Build from code shows the path first. Create opens the new map, so the request to build it
 * reaches that map's conversation and no other folder's.
 */
export function PickedCodeProjectDialog() {
  const { pickedCodeProject, dismissPickedCodeProject, openRecent } = useLocalVault('pickedCodeProject');
  const navigate = useNavigate();
  const { prepare, handoff: handToAgent } = useCodeProjectHandoff();
  const build = useBuildFromCode({
    openRecord: openRecent,
    handoff: useCallback((location: ProjectVaultLocation) => {
      void navigate(DESTINATION_ADDRESS.map);
      handToAgent(location);
    }, [navigate, handToAgent]),
  });
  const { offerProject, reset, location } = build;

  useEffect(() => {
    if (!pickedCodeProject) return;
    dismissPickedCodeProject();
    prepare();
    void offerProject(pickedCodeProject, { asPicked: true });
  }, [pickedCodeProject, dismissPickedCodeProject, prepare, offerProject]);

  const openAsIs = useCallback(() => {
    const projectRoot = location?.projectRoot;
    reset();
    if (!projectRoot) return;
    const now = Date.now();
    const handle = createTauriVaultHandle(projectRoot);
    void openRecent({
      id: CURRENT_LOCAL_FS_HANDLE_ID,
      handle,
      desktopRootPath: projectRoot,
      name: handle.name,
      createdAt: now,
      lastAccessedAt: now,
    });
  }, [location, reset, openRecent]);

  return <BuildFromCodeConfirmDialog build={build} onOpenAsIs={openAsIs} />;
}
