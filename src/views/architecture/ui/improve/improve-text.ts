import type { useFormatter, useTranslations } from 'use-intl';

import type {
  HarnessImproveKind,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';

import { EVIDENCE_UNIT, formatCount, formatMinutes, formatTokens } from '../../lib/improve-format';

export type ImproveT = ReturnType<typeof useTranslations<'harnessImprove'>>;
export type ImproveFormat = ReturnType<typeof useFormatter>;

/** A date as the tables and lines name it: month and day. */
export function shortDate(format: ImproveFormat, atMs: number): string {
  return format.dateTime(new Date(atMs), { month: 'short', day: 'numeric' });
}

export function dateAndTime(format: ImproveFormat, atMs: number): string {
  return format.dateTime(new Date(atMs), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** One evidence row's figure, saying what it counts (`EVIDENCE_UNIT`). */
export function evidenceText(t: ImproveT, kind: HarnessImproveKind, value: number, locale: string): string {
  switch (EVIDENCE_UNIT[kind]) {
    case 'tokens':
      return t('units.tokens', { tokens: formatTokens(value, locale) });
    case 'calls':
      return t('units.calls', { count: value });
    case 'chars':
      return t('units.chars', { count: value });
    case 'minutes':
      return formatMinutes(value, locale);
    case 'count':
      return formatCount(value, locale);
  }
}

/**
 * Why Keep or Undo left the files as they were. Rust's refusal carries no cause for `writeFailed`,
 * so its `{reason}` reads the catalogue's general `reason.unreadable`. `held` reads as a file that
 * changed after the check: the next check withdraws or re-proposes it.
 */
export function writeErrorText(t: ImproveT, error: HarnessImproveWriteError | null, file: string): string {
  switch (error) {
    case 'changedSince':
    case 'held':
      return t('error.changedSince', { file });
    case 'undoChanged':
      return t('error.undoChanged', { file });
    case 'noteEdited':
      return t('error.noteEdited', { note: file });
    case 'managed':
      return t('managed.body');
    default:
      return t('error.writeFailed', { file, reason: t('reason.unreadable') });
  }
}

export function kindTitle(t: ImproveT, kind: HarnessImproveKind): string {
  return t(`kinds.${kind}.title`);
}
