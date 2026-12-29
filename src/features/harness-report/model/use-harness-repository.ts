import { useEffect, useMemo, useState } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { useDataSourceMode, useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { goneSourceProject, resolveSourceBinding } from './use-harness-report';

/** A project's slug as Harness names it: its `slug` field, else its file's name. */
export function projectSlugs(docs: readonly VaultDoc[]): string[] {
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
 * connected, several are, or the binding could not be read, which `unread` says; `goneProject` is whose folder
 * was and is not on the disk, so no other folder may stand in for it. `settled` says that answer is final, so
 * a screen that reads another folder without one does not draw that folder first. The binding is
 * read again with each look at Git, which a connection made on any screen raises, and with a changed
 * `attempt`, the last answer standing until the next lands.
 */
export function useBoundCodeFolder(enabled: boolean = true, attempt = 0): { root: string | null; goneProject: string | null; unread: boolean; settled: boolean } {
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status');
  const docs = useOpenFolderManifest().docs;
  const slugKey = useMemo(() => projectSlugs(docs).join('\0'), [docs]);
  const handle =
    enabled && mode === 'local' && vault.status === 'loaded' && vault.handle && getTauriVaultRootPath(vault.handle) ? vault.handle : null;
  const look = useGitLook();
  const [found, setFound] = useState<{ handle: FileSystemDirectoryHandle; slugKey: string; root: string | null; goneProject: string | null; unread: boolean } | null>(null);

  useEffect(() => {
    if (!handle || slugKey === '') return undefined;
    let cancelled = false;
    const settle = (root: string | null, goneProject: string | null, unread = false) => {
      if (cancelled) return;
      setFound((held) =>
        held?.handle === handle && held.slugKey === slugKey && held.root === root && held.goneProject === goneProject && held.unread === unread
          ? held
          : { handle, slugKey, root, goneProject, unread },
      );
    };
    const slugs = slugKey.split('\0');
    void (async () => {
      try {
        const binding = await resolveSourceBinding(handle, slugs);
        settle(binding?.rootPath ?? null, binding ? null : await goneSourceProject(handle, slugs));
      } catch {
        settle(null, null, true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handle, slugKey, attempt, look]);

  const answered = handle !== null && found?.handle === handle && found.slugKey === slugKey;
  return {
    root: answered ? found.root : null,
    goneProject: answered ? found.goneProject : null,
    unread: answered && found.unread,
    settled: handle === null || slugKey === ''
      ? !enabled || !(vault.status === 'loading' || vault.status === 'opening')
      : answered,
  };
}

/** The connected code folder alone, for the rail and For you, which wait for no answer. */
export function useHarnessRepository(): string | null {
  return useBoundCodeFolder().root;
}
