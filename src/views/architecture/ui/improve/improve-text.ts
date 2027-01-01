import type { useFormatter, useTranslations } from 'use-intl';

import type {
  HarnessImproveKind,
  HarnessImproveProposal,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';

import {
  EVIDENCE_UNIT,
  formatCount,
  formatMinutes,
  formatShare,
  formatTokens,
  IMPROVE_RULE_KEY,
  type ImproveRuleText,
} from '../../lib/improve-format';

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
 * Why Keep or Undo left the files as they were. `held` reads as a file that changed after the check:
 * the next check withdraws or re-proposes it. `file` is the one it is about; of `memoryFolderFound`, the folder.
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
    case 'noMemoryFolder':
      return t('error.noMemoryFolder');
    case 'memoryFolderFound':
      return t('error.memoryFolderFound', { folder: file });
    default:
      return t('error.writeFailed', { file });
  }
}

export function kindTitle(t: ImproveT, kind: HarnessImproveKind): string {
  return t(`kinds.${kind}.title`);
}

export function ruleText(t: ImproveT, proposal: HarnessImproveProposal): ImproveRuleText {
  const key = IMPROVE_RULE_KEY[proposal.kind];
  return { name: t(`rules.${key}.name`), description: t(`rules.${key}.description`), body: t(`rules.${key}.body`) };
}

/**
 * A share of the week. Turn time is measured apart from the calls in it, so a part can pass the whole Atlas saw:
 * past it there is no share, and it reads as how many times the whole it is.
 */
export function shareText(t: ImproveT, share: number, locale: string): string {
  return share > 1 ? t('units.times', { times: formatCount(share, locale) }) : formatShare(share, locale);
}

/** The same inside a sentence; `over` is for a language that joins the two in other words. */
export const shareWords = (t: ImproveT, share: number, locale: string) => ({ share: shareText(t, share, locale), over: String(share > 1) });

/** A kind's largest figure, or the limit it is held to, without the word that counts it. */
export function figureText(kind: HarnessImproveKind, value: number, locale: string): string {
  switch (EVIDENCE_UNIT[kind]) {
    case 'tokens':
      return formatTokens(value, locale);
    case 'minutes':
      return formatMinutes(value, locale);
    default:
      return formatCount(value, locale);
  }
}

/** What a kind did over the last 7 days and its share of the context or turn time. */
export function weekText(t: ImproveT, { kind, problem, cost }: HarnessImproveProposal, locale: string): string {
  const share = shareWords(t, cost.share, locale);
  const count = problem.count ?? 0;
  const limit = figureText(kind, problem.limit ?? 0, locale);
  switch (kind) {
    case 'longSession':
      return t('detail.week.longSession', { count, total: problem.total ?? 0, ...share });
    case 'waitTurns':
      return t('detail.week.waitTurns', { sessions: problem.sessions ?? 0, turns: problem.turns ?? 0, ...share });
    case 'repeatCommand':
    case 'overlap':
      return t(`detail.week.${kind}`, share);
    default:
      return t(`detail.week.${kind}`, { count, limit, ...share });
  }
}

/** The finding as a sentence, for a proposal no single figure draws. */
export function problemText(t: ImproveT, kind: HarnessImproveKind, problem: HarnessImproveProposal['problem'], locale: string): string {
  const count = problem.count ?? 0;
  const sessions = problem.sessions ?? 0;
  const minutes = formatMinutes(problem.minutes ?? 0, locale);
  const context = formatTokens(problem.contextTokens ?? 0, locale);
  const largest = formatCount(problem.largest ?? 0, locale);
  switch (kind) {
    case 'longSession':
      return t('kinds.longSession.problem', { count, total: problem.total ?? 0, messages: problem.messages ?? 0, context });
    case 'bigOutput':
      return t('kinds.bigOutput.problem', { count, sessions, tool: problem.tool ?? '', size: t('units.chars', { count: problem.sizeChars ?? 0 }) });
    case 'repeatCommand':
      return t('kinds.repeatCommand.problem', { sessions, minutes });
    case 'wideSubagent':
      return t('kinds.wideSubagent.problem', { count, calls: formatCount(problem.calls ?? 0, locale), context });
    case 'longCall':
      return t('kinds.longCall.problem', { count, minutes, longest: formatMinutes(problem.longestMinutes ?? 0, locale) });
    case 'waitTurns':
      return t('kinds.waitTurns.problem', { sessions, turns: problem.turns ?? 0, largest, tokens: t('units.tokens', { tokens: context }) });
    case 'overlap':
      return t('kinds.overlap.problem', { sessions, minutes, peak: formatCount(problem.peak ?? 0, locale) });
  }
}
