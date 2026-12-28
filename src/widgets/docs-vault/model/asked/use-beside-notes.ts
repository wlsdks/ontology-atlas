import { useCallback } from 'react';
import { useLocale } from 'use-intl';
import { useFolderAnswerState } from '@/features/vault-ontology';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import type { BesideNote } from '@/shared/lib/open-vault/validation-protocol';

const NONE: readonly BesideNote[] = [];

/** The concepts `question` names and the documents tied to `slug`. None until Rust answers, or when it cannot. */
export function useBesideNotes(slug: string, question: string): { notes: readonly BesideNote[]; isRead: boolean } {
  const locale = useLocale();
  const ask = useCallback(
    async (at: OpenVaultIdentity) => (await askValidation(at, { type: 'beside', slug, text: question, locale })).notes,
    [slug, question, locale],
  );
  const { value, waiting } = useFolderAnswerState<readonly BesideNote[]>(`beside ${locale} ${slug} ${question}`, ask);
  return { notes: value ?? NONE, isRead: !waiting };
}
