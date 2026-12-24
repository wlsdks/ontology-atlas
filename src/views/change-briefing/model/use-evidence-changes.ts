import { useMemo } from 'react';

import { useGitAnswer, useOpenFolderRoot, type GitQuestion } from '@/features/vault-ontology';
import type { EvidenceChanges } from '@/shared/contract/git';
import { call } from '@/shared/lib/atlas-client/call';
import type { RecheckRow } from './recheck';
import { documentPath } from './recheck-settle';

export type EvidenceChangesState = { kind: 'reading' } | EvidenceChanges;

const questionOf = (vaultPath: string, document: string, source: string | null, commits: readonly string[]): GitQuestion<EvidenceChanges> => ({
  key: ['evidence-changes', document, source ?? '', ...commits].join('\0'),
  async ask() {
    const reply = await call('evidence_changes', { vaultPath, document, source, commits: [...commits] });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    return { value: reply.value };
  },
  isSame: (shown, next) => JSON.stringify(shown) === JSON.stringify(next),
});

/** What `commits` changed in the code the row's document cites. Asked only while something draws it. */
export function useEvidenceChanges({ docSlug, source }: RecheckRow, commits: readonly string[]): EvidenceChangesState {
  const root = useOpenFolderRoot();
  const named = commits.join(' ');
  const question = useMemo(() => (root === null || !docSlug ? null : questionOf(root, documentPath(docSlug), source ?? null, named.split(' '))), [root, docSlug, source, named]);
  const { value, status } = useGitAnswer(question);
  if (value) return value;
  return status === 'unreadable' ? { kind: 'unread', why: 'unreadable' } : { kind: 'reading' };
}
