import type { useFormatter, useTranslations } from 'use-intl';

import type {
  HarnessImproveKind,
  HarnessImproveProposal,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';

import { formatCount, formatMinutes, formatShare, formatTokens } from '../../lib/improve-format';

export type ImproveT = ReturnType<typeof useTranslations<'harnessImprove'>>;
export type ImproveFormat = ReturnType<typeof useFormatter>;

/** A date as the tables and lines name it: month and day. */
export function shortDate(format: ImproveFormat, atMs: number): string {
  return format.dateTime(new Date(atMs), { month: 'short', day: 'numeric' });
}

export function dateAndTime(format: ImproveFormat, atMs: number): string {
  return format.dateTime(new Date(atMs), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** `kinds.<kind>.problem` with the raw values Rust measured, each in its unit. */
export function problemText(t: ImproveT, proposal: HarnessImproveProposal, locale: string): string {
  const args = proposal.problem;
  const count = args.count ?? 0;
  switch (proposal.kind) {
    case 'longSession':
      return t('kinds.longSession.problem', {
        count,
        total: args.total ?? 0,
        context: formatTokens(args.contextTokens ?? 0, locale),
        messages: args.messages ?? 0,
      });
    case 'bigOutput':
      return t('kinds.bigOutput.problem', {
        count,
        sessions: args.sessions ?? 0,
        size: formatCount(args.sizeChars ?? 0, locale),
        tool: args.tool ?? 'other',
      });
    case 'repeatCommand':
      return t('kinds.repeatCommand.problem', {
        sessions: args.sessions ?? 0,
        minutes: formatMinutes(args.minutes ?? 0, locale),
      });
    case 'wideSubagent':
      return t('kinds.wideSubagent.problem', {
        count,
        calls: args.calls ?? 0,
        context: formatTokens(args.contextTokens ?? 0, locale),
      });
    case 'longCall':
      return t('kinds.longCall.problem', {
        count,
        minutes: formatMinutes(args.minutes ?? 0, locale),
        longest: formatMinutes(args.longestMinutes ?? 0, locale),
      });
  }
}

/** The weekly cost line: tokens or minutes, never both, and `proposal.costNone` with neither. */
export function costText(t: ImproveT, proposal: HarnessImproveProposal, locale: string): string {
  const { tokens, minutes, share } = proposal.cost;
  if (tokens !== null) return t('proposal.costTokens', { share: formatShare(share, locale), tokens: formatTokens(tokens, locale) });
  if (minutes !== null) return t('proposal.costMinutes', { share: formatShare(share, locale), minutes: formatMinutes(minutes, locale) });
  return t('proposal.costNone');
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
