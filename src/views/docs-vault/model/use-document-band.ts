import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { recordedUnknownsInTexts } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import type { DocumentProblems, ReviewQueueRow } from '@/shared/lib/open-vault/validation-protocol';
import type { DocumentBandMark } from '@/widgets/docs-vault';
import { useChangedSinceReviewLine } from '@/features/vault-ontology';

export interface DocumentBandContent {
  mark: DocumentBandMark;
  line: string;
  /** The line of the file that could not be read, and its text. */
  fileLine?: number;
  detail?: string | null;
}

/** What only the file's text says: the line that was not read, and the first question the document asks. */
interface FileWords {
  of: string;
  line: string | null;
  question: string | null;
}

/** Whether the file's bytes are no UTF-8 text: what is known of it says nothing of the words in it, and nothing is written to it. */
export const isNotText = (problems: DocumentProblems | null): boolean => problems?.issues.some(({ code }) => code === 'not-utf8') ?? false;

/** The text is read again only for a fault or a question without a note, and when the file changes. */
function useFileWords(doc: VaultDoc, getDocContent: ((slug: string) => Promise<string>) | undefined, wants: { line: number | null; question: boolean }): FileWords | null {
  const { line, question } = wants;
  const key = line === null && !question ? null : `${doc.slug} ${doc.mtime ?? ''} ${line ?? ''} ${question}`;
  const [words, setWords] = useState<FileWords | null>(null);
  useEffect(() => {
    if (key === null || !getDocContent) return undefined;
    let isCurrent = true;
    const read = async () => {
      const text = await getDocContent(doc.slug);
      const asked = question ? (await recordedUnknownsInTexts([[doc.slug, text]]))?.rows.find((row) => row.state === 'question') : undefined;
      if (isCurrent) setWords({ of: key, line: line === null ? null : text.split('\n')[line - 1]?.trim() ?? null, question: asked?.statement ?? null });
    };
    // Without the words the band still says what is known; the body's own failure is told by the viewer.
    read().catch(() => { if (isCurrent) setWords({ of: key, line: null, question: null }); });
    return () => { isCurrent = false; };
  }, [doc.slug, getDocContent, key, line, question]);
  return words?.of === key ? words : null;
}

/**
 * The one line a document leads with, or `null` when nothing waits: a file or a head that cannot be read,
 * then what a person has to settle, then a text that changed since a person said it was right.
 */
export function useDocumentBand({ doc, problems, reviewRow, getDocContent }: {
  doc: VaultDoc;
  problems: DocumentProblems | null;
  reviewRow: ReviewQueueRow | undefined;
  getDocContent: ((slug: string) => Promise<string>) | undefined;
}): DocumentBandContent | null {
  const t = useTranslations('docsVault.documentBand');
  const tIssue = useTranslations('docsVault.frontmatterBlock.validatorIssues');
  const changedLine = useChangedSinceReviewLine();
  const unread = problems?.unreadLine ?? null;
  const asksText = unread === null && reviewRow?.reason === 'raised' && !reviewRow.note;
  const words = useFileWords(doc, getDocContent, { line: unread?.line ?? null, question: asksText });
  if (isNotText(problems)) return { mark: 'fault', line: tIssue('notUtf8') };
  if (unread) {
    return { mark: 'fault', line: t(`fault.${unread.fault}`, { line: unread.line }), fileLine: unread.line, detail: words?.line ?? null };
  }
  if (reviewRow?.reason === 'raised') {
    if (reviewRow.note) return { mark: 'question', line: reviewRow.note };
    return words === null && getDocContent ? null : { mark: 'question', line: words?.question ?? t('noQuestion') };
  }
  if (reviewRow?.reason === 'changed-since-review') {
    return { mark: 'changed', line: changedLine({ by: reviewRow.reviewedBy, on: doc.frontmatter?.reviewed_at }) };
  }
  return null;
}
