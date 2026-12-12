import { useEffect, useMemo, useState } from 'react';

import { useHarnessImprove } from '@/entities/harness-improve';
import { useDataSourceMode, useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { resolveSourceBinding } from '@/features/harness-report';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/**
 * The repository Harness reads for the open folder, the same one-binding rule as its page; `null`
 * while none is connected, several are, or the folder is not the app's.
 */
function useHarnessRepository(): string | null {
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status');
  const docs = useOpenFolderManifest().docs;
  const slugKey = useMemo(
    () =>
      docs
        .filter((doc) => doc.frontmatter.kind === 'project')
        .map((doc) => doc.frontmatter.slug)
        .filter((slug): slug is string => typeof slug === 'string')
        .join('\0'),
    [docs],
  );
  const handle = mode === 'local' && vault.status === 'loaded' && vault.handle && getTauriVaultRootPath(vault.handle) ? vault.handle : null;
  const [found, setFound] = useState<{ handle: FileSystemDirectoryHandle; slugKey: string; root: string | null } | null>(null);

  useEffect(() => {
    if (!handle) return undefined;
    let cancelled = false;
    resolveSourceBinding(handle, slugKey ? slugKey.split('\0') : []).then(
      (binding) => {
        if (!cancelled) setFound({ handle, slugKey, root: binding?.rootPath ?? null });
      },
      () => {
        if (!cancelled) setFound({ handle, slugKey, root: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [handle, slugKey]);

  return handle && found?.handle === handle && found.slugKey === slugKey ? found.root : null;
}

/**
 * Improve's count for the rail: the proposals waiting in the connected repository, 0 with none,
 * before the first read, and on a failed read. Read again on every `harness-improve-changed`.
 */
export function useHarnessImproveCount(): number {
  const { load } = useHarnessImprove(useHarnessRepository());
  return load.status === 'ready' ? load.state.badgeCount : 0;
}
