import type {
  HarnessImproveKind,
  HarnessImproveReason,
  HarnessImproveRetention,
  HarnessImproveWeekCell,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { formatSize } from '@/shared/lib/format-size';

/** The habit note each kind keeps, by its `rules.*` key in `harnessImprove.json`. */
export const IMPROVE_RULE_KEY: Readonly<Record<HarnessImproveKind, string>> = {
  longSession: 'newSession',
  bigOutput: 'readParts',
  repeatCommand: 'reuseOutput',
  wideSubagent: 'briefSubagents',
  longCall: 'backgroundCalls',
};

/** Claude Code's memory index, the file a Keep appends its one line to. */
export const MEMORY_INDEX_FILE = 'MEMORY.md';

/** The after-sessions a kept change waits for before it is judged. */
export const WATCH_SESSIONS = 15;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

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
  if (kind === 'longCall') return formatMinutes(value, locale);
  return formatCount(value, locale);
}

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

/** The last path segment of a repository root, as `action.neverHint` names it. */
export function repositoryName(root: string): string {
  return root.split(/[\\/]+/).filter(Boolean).pop() ?? root;
}
