import { useCallback, useRef, useState } from 'react';
import { projectRootForVault } from '@/features/acp-session';
import { gitStatus } from '@/shared/lib/git/tauri-git';
import { bindingStands, enclosingRepository } from '@/shared/lib/project-source/history-source';
import { createVaultFileProjectSourceStore } from '@/shared/lib/project-source/project-source-store';

/**
 * The project's binding entries (none asked with no project), then, unless they stand, whether the
 * project above an Atlas-made folder is the top of the work tree the folder lives in.
 */
async function askEnclosing(vault: string, handle: FileSystemDirectoryHandle | null, project: string): Promise<string | null> {
  const projectFolder = projectRootForVault(vault);
  if (!projectFolder) return null;
  const binding = project && handle ? await createVaultFileProjectSourceStore(handle).list(project) : null;
  if (bindingStands(binding)) return null;
  const status = await gitStatus(vault).catch(() => null);
  return enclosingRepository({ binding, repoRoot: status?.repoRoot ?? null, projectFolder });
}

/**
 * The work tree Merged may read in place of a missing binding (`historySource`'s `enclosing`):
 * undefined until `ask` settles it for this folder and project, then a path or null. The page asks
 * only once the project's bound read found no binding. Kept per folder and project, not per
 * reload: a reload re-reads the history, never the decision.
 */
export function useEnclosingRepository(vault: string | null, handle: FileSystemDirectoryHandle | null, project: string) {
  const key = JSON.stringify([vault, project]);
  const [settled, setSettled] = useState<Readonly<Record<string, string | null>>>({});
  const asked = useRef(new Set<string>());
  const ask = useCallback(() => {
    if (!vault || asked.current.has(key)) return;
    asked.current.add(key);
    const settle = (root: string | null) => setSettled(previous => ({ ...previous, [key]: root }));
    void askEnclosing(vault, handle, project).then(settle, () => settle(null));
  }, [vault, handle, project, key]);
  return { enclosing: key in settled ? settled[key] : undefined, ask };
}
