import { useMemo } from 'react';

import type { VaultManifest } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import { docDatesOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { sameEntries, useGitAnswer, useOpenFolderRoot, type GitQuestion } from './git-answers';

const NO_DATES: ReadonlyMap<string, string> = new Map();

/** When each note's file was written. */
export function manifestToFreshnessIndex(manifest: VaultManifest): Map<string, string> {
  return new Map(manifest.docs.map((doc) => [doc.slug, doc.updatedAt]));
}

interface CommitDates {
  /** Per note that has not changed since its last commit, when that was. */
  committedAt: ReadonlyMap<string, string>;
  /** The files' own dates the answer was made for. */
  fileDates: ReadonlyMap<string, string>;
}

const COMMIT_DATES: GitQuestion<CommitDates> = {
  key: 'doc-dates',
  async ask(at, look, folder) {
    const reply = await docDatesOfOpenVault(at, look);
    if (reply.answer === 'history-moving') return 'moving';
    const { docs } = folder.manifest;
    const committedAt = new Map<string, string>();
    for (const commit of reply.commits) {
      for (const note of commit.notes) {
        const slug = docs[note]?.slug;
        if (slug !== undefined) committedAt.set(slug, commit.committedAt);
      }
    }
    return { value: { committedAt, fileDates: manifestToFreshnessIndex(folder.manifest) } };
  },
  isSame: (shown, next) => sameEntries(shown.committedAt, next.committedAt) && sameEntries(shown.fileDates, next.fileDates),
};

export interface VaultDocDates {
  index: ReadonlyMap<string, string>;
  /** Git is being asked for the first time; nothing is dated, or file dates flash everything as changed today. */
  reading: boolean;
}

/**
 * When each note last changed: its last commit, or its file's own date when it changed since, was
 * never committed or Git cannot be read. A file date alone is not a change date, since a clone or
 * checkout stamps every file.
 */
export function useVaultDocDates(): VaultDocDates {
  const vault = useLocalVaultState('manifest', 'status');
  const manifest = vault.status === 'loaded' ? vault.manifest : null;
  const root = useOpenFolderRoot();
  const { value: dates, status } = useGitAnswer(manifest && root ? COMMIT_DATES : null);

  return useMemo<VaultDocDates>(() => {
    if (!manifest) return { index: NO_DATES, reading: false };
    if (!root || status === 'unreadable') return { index: manifestToFreshnessIndex(manifest), reading: false };
    if (!dates) return { index: NO_DATES, reading: true };
    const index = new Map<string, string>();
    for (const { slug, updatedAt } of manifest.docs) {
      // A file saved since the answer is dated by its file until Git is heard again.
      const committedAt = dates.fileDates.get(slug) === updatedAt ? dates.committedAt.get(slug) : undefined;
      index.set(slug, committedAt ?? updatedAt);
    }
    return { index, reading: false };
  }, [manifest, root, dates, status]);
}

/** The manifest's own file dates, for "was this file written since I opened it", which a commit must not answer. */
export function useVaultDocFileDates(): ReadonlyMap<string, string> {
  const vault = useLocalVaultState('manifest', 'status');
  const manifest = vault.status === 'loaded' ? vault.manifest : null;
  return useMemo(() => (manifest ? manifestToFreshnessIndex(manifest) : NO_DATES), [manifest]);
}
