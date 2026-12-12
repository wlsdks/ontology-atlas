import type {
  HarnessImproveKind,
  HarnessImproveReason,
  HarnessImproveRetention,
  HarnessImproveWeekCell,
  HarnessImproveWeeklyRow,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { formatSize } from '@/shared/lib/format-size';

/** The habit note each kind keeps, by its `rules.*` key in `harnessImprove.json`. */
export const IMPROVE_RULE_KEY: Readonly<Record<HarnessImproveKind, string>> = {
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

/** The after-sessions a kept change waits for before it is judged. */
export const WATCH_SESSIONS = 15;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const WEEK_MS = 7 * 24 * HOUR_MS;

/** Lines an excerpt shows before Show all; a file this long or shorter shows whole. */
export const PREVIEW_LINES = 8;

export interface ImproveRuleText {
  name: string;
  description: string;
  body: string;
}

/**
 * The two files Keep would write, as the person reads them before pressing it. The text comes from
 * the same catalogue Rust builds the note from, in the same locale; the page only shows it (and,
 * under managed settings, copies it), and never sends it anywhere to be written.
 */
export function keepPreview(file: string, rule: ImproveRuleText): { note: string[]; indexLine: string } {
  return {
    note: ['---', `name: ${rule.name}`, `description: ${rule.description}`, 'metadata:', '  type: feedback', '---', '', rule.body],
    indexLine: `- [${rule.name}](${file}) — ${rule.description}`,
  };
}

/** What Copy puts on the clipboard under managed settings: the note, then the index line. */
export function keepPreviewText(file: string, rule: ImproveRuleText): string {
  const { note, indexLine } = keepPreview(file, rule);
  return `${file}\n\n${note.join('\n')}\n\n${MEMORY_INDEX_FILE}\n\n${indexLine}\n`;
}

/** Bytes as a person reads them at session start: bytes below a kilobyte, one decimal to a megabyte. */
export function formatBytes(bytes: number, locale: string): string {
  const size = Math.abs(bytes);
  if (size < 1000) {
    return new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', unitDisplay: 'long' }).format(size);
  }
  if (size < 1_000_000) {
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: 'kilobyte',
      unitDisplay: 'short',
      maximumFractionDigits: 1,
    }).format(size / 1000);
  }
  return formatSize(size, locale);
}

export function formatMinutes(minutes: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'minute',
    unitDisplay: 'short',
    maximumFractionDigits: minutes < 10 ? 1 : 0,
  }).format(minutes);
}

export function formatMilliseconds(ms: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'millisecond', unitDisplay: 'short', maximumFractionDigits: 0 }).format(ms);
}

export function formatTokens(tokens: number, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 0 }).format(tokens);
}

export function formatShare(share: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: share < 0.1 ? 1 : 0 }).format(share);
}

export function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

/**
 * A kind's figure (`figures.*`) in the unit its name gives: context tokens for long sessions,
 * minutes for long calls, a plain count otherwise.
 */
export function formatFigure(kind: HarnessImproveKind, value: number, locale: string): string {
  if (kind === 'longSession') return formatTokens(value, locale);
  if (kind === 'longCall' || kind === 'overlap') return formatMinutes(value, locale);
  return formatCount(value, locale);
}

/**
 * What one evidence row's figure counts. Rust keeps each session's largest instance of the kind:
 * a context size, a run's tool calls, a result's length, a call's whole duration in minutes, or a
 * plain count of turns.
 */
export type EvidenceUnit = 'tokens' | 'calls' | 'chars' | 'minutes' | 'count';

export const EVIDENCE_UNIT: Readonly<Record<HarnessImproveKind, EvidenceUnit>> = {
  longSession: 'tokens',
  wideSubagent: 'calls',
  bigOutput: 'chars',
  repeatCommand: 'minutes',
  longCall: 'minutes',
  waitTurns: 'count',
  overlap: 'minutes',
};

/** How many days `read.kept` names; `null` under Off, which reads `read.keptOff`. */
export function retentionDays(retention: HarnessImproveRetention): number | null {
  if (retention === 'd30') return 30;
  if (retention === 'd120') return 120;
  if (retention === 'd365') return 365;
  return null;
}

/** One line per reason a file was not read, in first-seen order, each with how many files it held back. */
export function partialLines(partial: readonly HarnessImproveReason[]): { reason: HarnessImproveReason; count: number }[] {
  const counts = new Map<HarnessImproveReason, number>();
  for (const reason of partial) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts].map(([reason, count]) => ({ reason, count }));
}

/** The week column a time falls in, or -1 when it lies outside every week shown. */
export function weekIndexOf(weeks: readonly HarnessImproveWeekCell[], atMs: number): number {
  return weeks.findIndex((week) => atMs >= week.weekAtMs && atMs < week.weekAtMs + WEEK_MS);
}

/** The 7 days the starting point measured: the week before the first week cell. */
export function startingWeekAt(firstWeekAtMs: number): number {
  return firstWeekAtMs - WEEK_MS;
}

/** Whether a kept change's tick falls in a week from `first` on, so the table shows its legend. */
export function ticksShown(rows: readonly HarnessImproveWeeklyRow[], first: number): boolean {
  return rows.some((row) => row.ticks.some((tick) => weekIndexOf(row.weeks, tick.atMs) >= first));
}

/**
 * Whether this week has no figure in any row yet: no settled session counted toward it. The view
 * model carries no per-week session count, so this is the one "too early" it can tell.
 */
export function thisWeekEmpty(rows: readonly HarnessImproveWeeklyRow[]): boolean {
  return rows.length > 0 && rows.every((row) => (row.weeks.at(-1)?.value ?? null) === null);
}

/** The last path segment of a repository root, as `action.neverHint` names it. */
export function repositoryName(root: string): string {
  return root.split(/[\\/]+/).filter(Boolean).pop() ?? root;
}

/**
 * How long ago a check ended, against a clock that ticks once a minute, or `null` for "just now":
 * under a minute, and any end the clock has not caught up with yet, so a past check never reads as
 * a future one.
 */
export function checkedAgoMs(checkedAtMs: number, nowMs: number): number | null {
  const ago = nowMs - checkedAtMs;
  return ago < MINUTE_MS ? null : ago;
}

/** Whole hours until the interval since the last check has passed again, at least one. */
export function nextCheckHours(checkedAtMs: number, nowMs: number, intervalHours: number): number {
  return Math.max(1, Math.round((checkedAtMs + intervalHours * HOUR_MS - nowMs) / HOUR_MS));
}
