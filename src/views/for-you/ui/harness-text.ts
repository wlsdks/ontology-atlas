import type { useTranslations } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveProposal, HarnessImproveWriteError } from '@/shared/lib/harness-improve/tauri-harness-improve';

/**
 * Improve's words for a proposal, read from its own catalogue (`harnessImprove.json`) the way
 * Harness › Improve builds them, so a proposal reads the same on both screens. The few formatters
 * mirror Improve's (`src/views/architecture/lib/improve-format.ts`); a view may not import another
 * view, so moving them into a shared layer is placement work of its own.
 */
export type ImproveT = ReturnType<typeof useTranslations<'harnessImprove'>>;

/**
 * The memory note each kind keeps, by its `rules.*` key: Rust's `Kind::rule_key`, which a Rust test
 * holds this table to (`the_note_your_turn_quotes_is_the_note_keep_writes`).
 */
const RULE_KEY: Readonly<Record<HarnessImproveKind, string>> = {
  longSession: 'newSession',
  bigOutput: 'readParts',
  repeatCommand: 'reuseOutput',
  wideSubagent: 'briefSubagents',
  longCall: 'backgroundCalls',
  waitTurns: 'waitForNotice',
  overlap: 'takeTurns',
};

/** Claude Code's memory index, the file a Keep appends its one line to. */
export const MEMORY_INDEX_FILE = 'MEMORY.md';

/** After-sessions a kept change waits for before it is judged. */
export const WATCH_SESSIONS = 15;

export function formatBytes(bytes: number, locale: string): string {
  const size = Math.abs(bytes);
  if (size < 1000) return new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', unitDisplay: 'long' }).format(size);
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilobyte', unitDisplay: 'short', maximumFractionDigits: 1 }).format(size / 1000);
}

function formatMinutes(minutes: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute', unitDisplay: 'short', maximumFractionDigits: minutes < 10 ? 1 : 0 }).format(minutes);
}

function formatTokens(tokens: number, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 0 }).format(tokens);
}

function formatShare(share: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: share < 0.1 ? 1 : 0 }).format(share);
}

function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

export function kindTitle(t: ImproveT, kind: HarnessImproveKind): string {
  return t(`kinds.${kind}.title`);
}

/** The note Keep would write: its name, its one-line description and its body. */
export function ruleOf(t: ImproveT, kind: HarnessImproveKind): { name: string; description: string; body: string } {
  const key = RULE_KEY[kind];
  return { name: t(`rules.${key}.name`), description: t(`rules.${key}.description`), body: t(`rules.${key}.body`) };
}

/** Why Improve's Keep left the files as they were, in Improve's own sentence for it. */
export function keepRefusalOf(t: ImproveT, error: HarnessImproveWriteError | null, file: string): string {
  switch (error) {
    case 'changedSince':
    case 'held':
      return t('error.changedSince', { file });
    case 'managed':
      return t('managed.body');
    case 'noMemoryFolder':
      return t('error.noMemoryFolder');
    default:
      return t('error.writeFailed', { file });
  }
}

/** For you's own words, where a proposal reads as one plain fact instead of Improve's two. */
export type ForYouT = ReturnType<typeof useTranslations<'forYou'>>;

/** The row's second line: one number with its noun (`forYou.sub.<kind>`). */
export function subLineOf(t: ForYouT, proposal: HarnessImproveProposal, locale: string): string {
  const args = proposal.problem;
  const count = args.count ?? 0;
  switch (proposal.kind) {
    case 'longSession':
      return t('sub.longSession', { count, total: args.total ?? 0 });
    case 'waitTurns':
      return t('sub.waitTurns', { turns: args.turns ?? 0 });
    case 'overlap':
      return t('sub.overlap', { peak: formatCount(args.peak ?? 0, locale) });
    case 'bigOutput':
      return t('sub.bigOutput', { count });
    case 'repeatCommand':
      return t('sub.repeatCommand', { sessions: args.sessions ?? 0 });
    case 'wideSubagent':
      return t('sub.wideSubagent', { count });
    case 'longCall':
      return t('sub.longCall', { count });
  }
}

/**
 * What the pattern cost, as a share of the week's context tokens or turn time and then the amount,
 * both Improve's own figures; the unit is the one Improve reads the share in.
 */
export function costLineOf(t: ForYouT, tImprove: ImproveT, proposal: HarnessImproveProposal, locale: string): string {
  const { tokens, minutes, share } = proposal.cost;
  const amount = tokens !== null ? tImprove('units.tokens', { tokens: formatTokens(tokens, locale) }) : minutes !== null ? formatMinutes(minutes, locale) : null;
  const part = t(tokens === null && minutes !== null ? 'cost.turnTime' : 'cost.context', { share: formatShare(share, locale) });
  return amount ? `${part} · ${amount}` : part;
}

/**
 * How many of the finding's cases the evidence lists, in what a case is: a subagent's run, or a
 * session (counted once, however many of its rows are listed), as Improve counts them.
 */
export function evidenceCountOf(t: ForYouT, { kind, evidence, problem }: HarnessImproveProposal): string {
  const subagents = kind === 'wideSubagent';
  const count = subagents ? evidence.length : new Set(evidence.map((row) => row.session8)).size;
  const found = subagents || kind === 'longSession' ? problem.count : problem.sessions;
  return t(subagents ? 'evidence.subagents' : 'evidence.sessions', { count, total: Math.max(count, found ?? 0) });
}

/** A kept change in one sentence: its figure before and after, and which way it went. */
export function changeLineOf(t: ForYouT, kind: HarnessImproveKind, before: number, after: number, locale: string): string {
  const plain = (value: number) => (kind === 'longSession' ? formatTokens(value, locale) : formatCount(value, locale));
  const [from, to] = [plain(before), plain(after)];
  const direction = from === to ? 'same' : after < before ? 'down' : 'up';
  return t(`change.${kind}`, { before: from, after: to, direction });
}

/** `kinds.<kind>.problem` filled from the proposal's raw arguments: the finding, in numbers. */
export function problemOf(t: ImproveT, proposal: HarnessImproveProposal, locale: string): string {
  const args = proposal.problem;
  const count = args.count ?? 0;
  const sessions = args.sessions ?? 0;
  const minutes = formatMinutes(args.minutes ?? 0, locale);
  const context = formatTokens(args.contextTokens ?? 0, locale);
  switch (proposal.kind) {
    case 'longSession':
      return t('kinds.longSession.problem', { count, total: args.total ?? 0, messages: args.messages ?? 0, context });
    case 'bigOutput':
      return t('kinds.bigOutput.problem', { count, sessions, tool: args.tool ?? '', size: t('units.chars', { count: args.sizeChars ?? 0 }) });
    case 'repeatCommand':
      return t('kinds.repeatCommand.problem', { sessions, minutes });
    case 'wideSubagent':
      return t('kinds.wideSubagent.problem', { count, calls: formatCount(args.calls ?? 0, locale), context });
    case 'longCall':
      return t('kinds.longCall.problem', { count, minutes, longest: formatMinutes(args.longestMinutes ?? 0, locale) });
    case 'waitTurns':
      return t('kinds.waitTurns.problem', { sessions, turns: args.turns ?? 0, largest: formatCount(args.largest ?? 0, locale), tokens: t('units.tokens', { tokens: formatTokens(proposal.cost.tokens ?? 0, locale) }) });
    case 'overlap':
      return t('kinds.overlap.problem', { sessions, minutes, peak: formatCount(args.peak ?? 0, locale) });
  }
}

/** One evidence session's figure, saying what it counts, as Improve's evidence table does. */
export function evidenceFigure(t: ImproveT, kind: HarnessImproveKind, value: number, locale: string): string {
  switch (kind) {
    case 'longSession':
      return t('units.tokens', { tokens: formatTokens(value, locale) });
    case 'wideSubagent':
      return t('units.calls', { count: value });
    case 'bigOutput':
      return t('units.chars', { count: value });
    case 'repeatCommand':
    case 'longCall':
    case 'overlap':
      return formatMinutes(value, locale);
    case 'waitTurns':
      return formatCount(value, locale);
  }
}
