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
 * The code folder Harness reads for the open ontology folder, by the same one-binding rule as its
 * page; `null` while `enabled` is off, the folder is not the app's or not loaded, none is
 * connected, several are, or the binding could not be read. Work status, the rail and For you
 * read it.
 */
export function useHarnessRepository(enabled: boolean = true): string | null {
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
  }, [handle, slugKey]);

  return handle && found?.handle === handle && found.slugKey === slugKey ? found.root : null;
}
