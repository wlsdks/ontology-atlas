import type { NoteDetails } from '@/shared/lib/open-vault/validation-protocol';
import type { VaultDoc } from '../model/vault-manifest';

/** What Rust reads of one note's body beyond its row. */
export type VaultDocDetail = NoteDetails;

export type DocumentRef = Pick<VaultDoc, 'slug' | 'path' | 'mtime'>;
