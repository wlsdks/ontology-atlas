import { useEffect, useMemo } from 'react';

import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useGitAnswer, useOpenFolderRoot, type GitQuestion } from '@/features/vault-ontology';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { call } from '@/shared/lib/atlas-client/call';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import type { RecheckRow } from './recheck';
import { documentOf, type CitedByDocument } from './review-queue';

/** `cited_code` refuses to read more at once. */
const DOCUMENTS_MAX = 4_096;
const NOTHING_CITED: CitedByDocument = new Map();

function citedCodeOf(vaultPath: string, name: string, rows: readonly RecheckRow[], withLines: boolean): GitQuestion<readonly CitedCode[]> {
  const documents = rows.slice(0, DOCUMENTS_MAX).flatMap((row) => {
    const document = documentOf(row);
    return document === null ? [] : [{ document, source: row.source ?? null }];
  });
  return {
    key: `${name}:${documents.map(({ document, source }) => `${source ?? ''}:${document}`).join('\n')}`,
    async ask() {
      if (documents.length === 0) return { value: [] };
      const reply = await call('cited_code', { vaultPath, documents, withLines });
      if (reply.kind === 'failed') throw new Error(reply.failure.code);
      return { value: reply.value };
    },
    isSame: (shown, next) => JSON.stringify(shown) === JSON.stringify(next),
  };
}

function useCitedQuestion(name: string, rows: readonly RecheckRow[] | null, withLines: boolean) {
  const root = useOpenFolderRoot();
  const question = useMemo(() => (root === null || rows === null ? null : citedCodeOf(root, name, rows, withLines)), [name, root, rows, withLines]);
  return { ...useGitAnswer(question), isAsked: question !== null };
}

/** How many of the lines each listed document cites have changed. What was counted before stands while a shorter or longer list is counted. */
export function useCitedCounts(rows: readonly RecheckRow[] | null): { cited: CitedByDocument; isRead: boolean } {
  const { value, status, isAsked } = useCitedQuestion('cited-counts', rows, false);
  const [kept, setKept] = useArrivalMemory<CitedByDocument>(`${useVaultSessionIdentityScope()}:cited-counts`, NOTHING_CITED);
  const cited = useMemo(() => (value ? new Map([...kept, ...value.map((code) => [code.document, code] as const)]) : kept), [kept, value]);
  const citedNow = useLatestRef(cited);
  useEffect(() => {
    if (value) setKept(citedNow.current);
  }, [citedNow, setKept, value]);
  const isKnown = rows !== null && rows.every((row) => row.docSlug === null || cited.has(documentOf(row)!));
  return { cited, isRead: !isAsked || value !== null || status === 'unreadable' || isKnown };
}

/** What one document says and the lines it cites, then and now; `null` until they are read, or when Git could not say. */
export function useCitedLines(row: RecheckRow | null): { code: CitedCode | null; isRead: boolean; isUnread: boolean } {
  const rows = useMemo(() => (row === null ? null : [row]), [row]);
  const { value, status, isAsked } = useCitedQuestion('cited-lines', rows, true);
  return { code: value?.[0] ?? null, isRead: !isAsked || value !== null || status === 'unreadable', isUnread: isAsked && value === null && status === 'unreadable' };
}
