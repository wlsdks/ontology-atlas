import type { useTranslations } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';

/**
 * Improve's words for a proposal, read from its own catalogue (`harnessImprove.json`) the way
 * Harness › Improve builds them, so a proposal reads the same on both screens. The few formatters
 * mirror Improve's (`src/views/architecture/lib/improve-format.ts`); a view may not import another
 * view, so moving them into a shared layer is placement work of its own.
 */
export type ImproveT = ReturnType<typeof useTranslations<'harnessImprove'>>;

/** The habit note each kind keeps, by its `rules.*` key. */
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

function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

/** A kind's figure in the unit its name gives, as Improve's kept rows show before and after. */
export function formatFigure(kind: HarnessImproveKind, value: number, locale: string): string {
  if (kind === 'longSession') return formatTokens(value, locale);
  if (kind === 'longCall' || kind === 'overlap') return formatMinutes(value, locale);
  return formatCount(value, locale);
}

export function kindTitle(t: ImproveT, kind: HarnessImproveKind): string {
  return t(`kinds.${kind}.title`);
}

/** The note Keep would write: its name, its one-line description and its body. */
export function ruleOf(t: ImproveT, kind: HarnessImproveKind): { name: string; description: string; body: string } {
  const key = RULE_KEY[kind];
  return { name: t(`rules.${key}.name`), description: t(`rules.${key}.description`), body: t(`rules.${key}.body`) };
}

/** The line Keep appends to the memory index, as Improve previews it. */
export function indexLineOf(file: string, rule: { name: string; description: string }): string {
  return `- [${rule.name}](${file}) — ${rule.description}`;
}

/** The row's second line: Improve's board sub line, both facts. */
export function subLineOf(t: ImproveT, proposal: HarnessImproveProposal, locale: string): string {
  const args = proposal.problem;
  const count = args.count ?? 0;
  const sessions = args.sessions ?? 0;
  const minutes = formatMinutes(args.minutes ?? 0, locale);
  const parts = ((): [string, string] => {
    switch (proposal.kind) {
      case 'wideSubagent':
        return [t('sub.wideSubagent.first', { count }), t('sub.wideSubagent.second', { calls: formatCount(args.calls ?? 0, locale) })];
      case 'longCall':
        return [t('sub.longCall.first', { count }), t('sub.longCall.second', { minutes })];
      case 'overlap':
        return [t('sub.overlap.first', { sessions }), t('sub.overlap.second', { peak: formatCount(args.peak ?? 0, locale) })];
      case 'longSession':
        return [t('sub.longSession.first', { count, total: args.total ?? 0 }), t('sub.longSession.second', { context: formatTokens(args.contextTokens ?? 0, locale) })];
      case 'bigOutput':
        return [t('sub.bigOutput.first', { count }), t('sub.bigOutput.second', { sessions })];
      case 'waitTurns':
        return [t('sub.waitTurns.first', { turns: args.turns ?? 0 }), t('sub.waitTurns.second', { sessions })];
      case 'repeatCommand':
        return [t('sub.repeatCommand.first', { sessions }), t('sub.repeatCommand.second', { minutes })];
    }
  })();
  return parts.join(' · ');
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

/** A share as Improve writes it: one decimal under a tenth. */
export function formatShare(share: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: share < 0.1 ? 1 : 0 }).format(share);
}

/** What a proposal's share is a fraction of, by Improve's own name for it. */
export function shareUnitOf(t: ImproveT, proposal: HarnessImproveProposal): string {
  return proposal.cost.minutes !== null && proposal.cost.tokens === null ? t('unit.turnTime') : t('unit.context');
}
