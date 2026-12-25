import { storedTextKeys } from '@/shared/lib/preferences/preference-storage/browser-storage';
import type { VaultDoc } from '../model/vault-manifest';

import { readEditorDraft, type EditorDraft } from './editor-draft';
import { draftStorageKey } from './editor-text';

/** A document whose file no longer stands in the folder while words the person never saved wait for it. */
export type StrandedDocument = Pick<EditorDraft, 'slug'> & { title: string };

/**
 * Every such document of a folder, the last written first. `held` are the slugs of its files, composed:
 * a disk may spell a Korean name in parts where the editor has it whole.
 */
export function strandedDocuments(vaultScope: string, held: ReadonlySet<string>): StrandedDocument[] {
  const ofFolder = draftStorageKey(vaultScope, '');
  return storedTextKeys()
    .filter((key) => key.startsWith(ofFolder) && !held.has(key.slice(ofFolder.length).normalize('NFC')))
    .flatMap((key) => readEditorDraft(vaultScope, key.slice(ofFolder.length)) ?? [])
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map(({ slug, title }) => ({ slug, title: title || slug.slice(slug.lastIndexOf('/') + 1) }));
}

/** The document those words are shown in: what the folder says of a file, it can no longer say of this one. */
export function documentOfStranded({ slug, title }: StrandedDocument): VaultDoc {
  return { slug, path: `${slug}.md`, title, tags: [], frontmatter: {}, linksOut: [], updatedAt: '' };
}
