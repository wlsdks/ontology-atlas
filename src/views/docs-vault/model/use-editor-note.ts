import { useTranslations } from 'use-intl';

import type { DocumentProblems } from '@/shared/lib/open-vault/validation-protocol';
import type { DocumentBandMark } from '@/widgets/docs-vault';
import type { DocumentBandContent } from './use-document-band';

/** What keeps the app from reading a saved file as the concept its writer meant. */
const UNREAD_KINDS = {
  'empty-kind': 'validatorIssues.emptyKind',
  'unknown-kind': 'validatorIssues.unknownKind',
  'parse-zero-keys': 'validatorIssues.parseZeroKeys',
} as const;

/**
 * What stays above the text while a person writes: what the app could not read of the file as last
 * saved, else the question the text is to answer.
 */
export function useEditorNote(problems: DocumentProblems | null, band: DocumentBandContent | null): { mark: DocumentBandMark; text: string } | null {
  const t = useTranslations('docsVault.frontmatterBlock');
  const unread = problems?.issues.find((issue): issue is typeof issue & { code: keyof typeof UNREAD_KINDS } => issue.code in UNREAD_KINDS)?.code;
  if (band?.mark === 'fault') return { mark: 'fault', text: band.line };
  if (unread) return { mark: 'fault', text: t(UNREAD_KINDS[unread]) };
  return band?.mark === 'question' ? { mark: 'question', text: band.line } : null;
}
