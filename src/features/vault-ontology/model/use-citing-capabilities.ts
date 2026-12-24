import { useCallback, useMemo } from 'react';

import { useOpenFolderManifest } from '@/entities/vault-session';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { capabilitiesCitingInOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { useFolderAnswerState } from './use-folder-answer';

/** By changed path, the slugs of the capability notes that cite it or a folder it lies in. */
export type CitingCapabilities = ReadonlyMap<string, readonly string[]>;

const NONE: CitingCapabilities = new Map();

/**
 * Which of the open folder's capabilities each repository path belongs to, only those `project`
 * names when it is given. `null` until Rust has answered about these paths; with no folder held, and
 * after a failure, no path belongs to any.
 */
export function useCitingCapabilities(paths: readonly string[], project: string | null): CitingCapabilities | null {
  // The documents of the revision asked, which the reply's positions point into.
  const { docs } = useOpenFolderManifest();
  const look = useGitLook();
  const input = useMemo(() => (paths.length > 0 ? JSON.stringify([project, paths]) : null), [project, paths]);
  const ask = useCallback(
    async (at: OpenVaultIdentity): Promise<CitingCapabilities> => {
      const found = await capabilitiesCitingInOpenVault(at, look, paths, project);
      const named = found.map((notes, path) => [paths[path]!, notes.flatMap((note) => docs[note]?.slug ?? [])] as const);
      return new Map(named.filter(([, slugs]) => slugs.length > 0));
    },
    [docs, look, paths, project],
  );
  const { value, waiting } = useFolderAnswerState(input, ask);
  if (value) return value;
  return waiting ? null : NONE;
}
