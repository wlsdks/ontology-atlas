import { useMemo } from 'react';
import { useDataSourceMode } from '@/entities/vault-session';
import { projectsOfManifest, useLocalVaultState } from '@/entities/vault-session';
import type { FolderProject } from '@/entities/docs-vault';
import type { DataSourceMode } from '@/shared/lib/vault-folder/data-source-mode';

export interface UseProjectsState {
  projects: FolderProject[];
  loaded: boolean;
  error: string | null;
  mode: DataSourceMode;
}

const NO_PROJECTS: FolderProject[] = [];

export function useProjects(): UseProjectsState {
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('manifest', 'status');

  const localProjects = useMemo(() => {
    if (mode !== 'local' || !vault.manifest) return NO_PROJECTS;
    return projectsOfManifest(vault.manifest) as FolderProject[];
  }, [mode, vault.manifest]);

  if (mode === 'local') {
    return {
      projects: localProjects,
      loaded: vault.status === 'loaded',
      error: null,
      mode,
    };
  }
  // With no folder open nothing is on its way, so the empty list is final.
  return { projects: NO_PROJECTS, loaded: true, error: null, mode };
}
