import { useCallback } from 'react';

import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import type { DocumentDraft, DocumentProblems } from '@/shared/lib/open-vault/validation-protocol';
import { useFolderAnswerState } from './use-folder-answer';

/**
 * Every finding the folder's count holds about one document, or `null` until Rust answers. `draft`
 * is a kind change being edited, judged as it would be saved; the last answer stays drawn while the
 * next draft's is out.
 */
export function useDocumentProblems(slug: string, draft: DocumentDraft | null): DocumentProblems | null {
  const input = `problems ${slug}`;
  const asked = draft === null ? null : JSON.stringify(draft);
  const ask = useCallback(
    (at: OpenVaultIdentity) =>
      askValidation(at, { type: 'document', slug, draft: asked === null ? null : (JSON.parse(asked) as DocumentDraft) }),
    [slug, asked],
  );
  return useFolderAnswerState<DocumentProblems>(input, ask, `${input} ${asked ?? ''}`).value;
}
