import { useEffect, useMemo, useState } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { useDataSourceMode, useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { resolveSourceBinding } from './use-harness-report';

/** A project's slug as Harness names it: its `slug` field, else its file's name. */
function projectSlugs(docs: readonly VaultDoc[]): string[] {
  return docs.flatMap((doc) => {
    if (doc.frontmatter.kind !== 'project') return [];
    const field = typeof doc.frontmatter.slug === 'string' ? doc.frontmatter.slug.trim() : '';
    const slug = field || doc.slug.split('/').pop() || doc.slug;
    return slug ? [slug] : [];
  });
}

/**
 * The code folder connected to the open ontology folder, by the one-binding rule Harness reads by.
 * `root` is `null` while `enabled` is off, the folder is not the app's or not loaded, none is
 * connected, several are, or the binding could not be read; `settled` says that answer is final, so
 * a screen that reads another folder without one does not draw that folder first. A changed
 * `attempt` reads the binding again, the last answer standing until it lands.
 */
export function useBoundCodeFolder(enabled: boolean = true, attempt = 0): { root: string | null; settled: boolean } {
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status');
  const docs = useOpenFolderManifest().docs;
  const slugKey = useMemo(() => projectSlugs(docs).join('\0'), [docs]);
  const handle =
    enabled && mode === 'local' && vault.status === 'loaded' && vault.handle && getTauriVaultRootPath(vault.handle) ? vault.handle : null;
  const [found, setFound] = useState<{ handle: FileSystemDirectoryHandle; slugKey: string; root: string | null } | null>(null);

  useEffect(() => {
    if (!handle || slugKey === '') return undefined;
    let cancelled = false;
    resolveSourceBinding(handle, slugKey.split('\0')).then(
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
  }, [handle, slugKey, attempt]);

  const answered = handle !== null && found?.handle === handle && found.slugKey === slugKey;
  return {
    root: answered ? found.root : null,
    settled: handle === null || slugKey === ''
      ? !enabled || !(vault.status === 'loading' || vault.status === 'opening')
      : answered,
  };
}

/** The connected code folder alone, for the rail and For you, which wait for no answer. */
export function useHarnessRepository(): string | null {
  return useBoundCodeFolder().root;
}
