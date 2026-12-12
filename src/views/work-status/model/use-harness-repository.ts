import { useEffect, useMemo, useState } from 'react';

import { useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { resolveSourceBinding } from '@/features/harness-report';
import { projectSlugsOfDocs } from '@/features/project-source-binding';

/** The code folder connected to the open ontology folder, the one Harness reads; `null` without one. */
export function useHarnessRepository(enabled: boolean): string | null {
  const { handle } = useLocalVaultState('handle');
  const docs = useOpenFolderManifest().docs;
  const slugKey = useMemo(() => projectSlugsOfDocs(docs).join('\0'), [docs]);
  const [bound, setBound] = useState<{ handle: FileSystemDirectoryHandle; slugKey: string; root: string | null } | null>(null);

  useEffect(() => {
    if (!enabled || !handle || slugKey === '') return undefined;
    let cancelled = false;
    void resolveSourceBinding(handle, slugKey.split('\0')).then(
      (binding) => {
        if (!cancelled) setBound({ handle, slugKey, root: binding?.rootPath ?? null });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, handle, slugKey]);

  return bound !== null && bound.handle === handle && bound.slugKey === slugKey ? bound.root : null;
}
