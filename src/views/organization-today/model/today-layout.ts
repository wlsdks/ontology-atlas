import type {
  CertaintyStep,
  OrganizationDocumentRef,
  OrganizationRisk,
  OrganizationToday,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/*
 * How Today lays out the crate's answer. Every step, risk, order, cap and count is the crate's
 * (`organization_today`); these only choose which of an answer's own values a row shows, and where.
 */

const WEAKEST_FIRST: readonly CertaintyStep[] = ['differ', 'thin', 'stated', 'firm'];

/** The mark a risk's row carries: accounts that differ when any reason differs, else its weakest step; `null` when nothing stands. */
export function riskMarkStep(risk: OrganizationRisk): CertaintyStep | null {
  const steps = new Set(risk.reasons.map((reason) => reason.step));
  return WEAKEST_FIRST.find((step) => steps.has(step)) ?? null;
}

/** The one clause of why a risk's row says, chosen from the risk's own values. */
export type RiskWhy =
  | { kind: 'late'; days: number }
  | { kind: 'soon'; days: number }
  | { kind: 'differ'; answers: string[] }
  | { kind: 'unknown'; says: string }
  | { kind: 'rests'; count: number }
  | { kind: 'answer'; says: string; answer: string };

export function riskWhy(risk: OrganizationRisk): RiskWhy | null {
  if (risk.daysLate !== null) return { kind: 'late', days: risk.daysLate };
  if (risk.daysUntil !== null) return { kind: 'soon', days: risk.daysUntil };
  const differing = risk.reasons.filter((reason) => reason.step === 'differ' && reason.answer !== null);
  if (differing.length > 1) return { kind: 'differ', answers: differing.map((reason) => reason.answer!) };
  if (risk.kind === 'oneSeat') return { kind: 'rests', count: risk.reasons.length };
  const first = risk.reasons[0];
  if (!first) return null;
  return first.answer === null ? { kind: 'unknown', says: first.says } : { kind: 'answer', says: first.says, answer: first.answer };
}

/** One party of a promise: its title, or the person themselves when it is their seat. */
export interface Party {
  slug: string;
  title: string;
  me: boolean;
}

export function partiesOf(refs: readonly OrganizationDocumentRef[], seat: OrganizationDocumentRef | null): Party[] {
  return refs.map((ref) => ({ slug: ref.slug, title: ref.title || ref.slug, me: seat !== null && ref.slug === seat.slug }));
}

type NewAnswer = OrganizationToday['new']['answers'][number];

/** A new answer and whether it opens its document's group: the document's title shows on that row only. */
export interface NewRow {
  answer: NewAnswer;
  opensGroup: boolean;
}

/** The crate's new answers, already grouped by document, marked where each group opens. */
export function newRows(answers: readonly NewAnswer[]): NewRow[] {
  return answers.map((answer, index) => ({ answer, opensGroup: index === 0 || answers[index - 1]!.document.slug !== answer.document.slug }));
}

/** The row a key moves to among `count` rows of one section; `null` for a key that walks nothing. */
export function nextRowIndex(index: number, key: string, count: number): number | null {
  if (count === 0) return null;
  switch (key) {
    case 'ArrowDown': return Math.min(count - 1, index + 1);
    case 'ArrowUp': return Math.max(0, index - 1);
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to`, both `YYYY-MM-DD`; calendar days, so no clock change moves it. */
export function daysFrom(from: string, to: string): number {
  const utc = (stamp: string) => {
    const [year, month, day] = stamp.split('-').map(Number);
    return Date.UTC(year!, month! - 1, day!);
  };
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** The day `days` after `stamp`. */
export function dayAfter(stamp: string, days: number): string {
  const [year, month, day] = stamp.split('-').map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + days));
  return next.toISOString().slice(0, 10);
}

/** A labelled day on the line, at a fraction of its length. */
export interface DayLabel {
  day: string;
  at: number;
  today: boolean;
}

export interface DayLine {
  from: string;
  to: string;
  /** Where today stands, 0 to 1. */
  today: number;
  /** Where each promise's due day stands, in the promises' order; `null` for a promise with no day. */
  marks: Array<number | null>;
  /** Today, the two ends and each due day, leaving out any closer than `minGap` to one kept before it. */
  labels: DayLabel[];
}

/**
 * The line of days the promises sit on: from the earliest of today and their due days to the
 * latest, at least `minDays` long, with today marked. `minGap` (a fraction of the length) keeps
 * two labels from printing over each other; today's label is kept first, then the ends.
 */
export function dayLine(today: string, dues: ReadonlyArray<string | null>, { minDays = 6, minGap = 0.1 } = {}): DayLine {
  const days = dues.filter((due): due is string => due !== null);
  let from = [today, ...days].reduce((earliest, day) => (day < earliest ? day : earliest));
  let to = [today, ...days].reduce((latest, day) => (day > latest ? day : latest));
  if (daysFrom(from, to) < minDays) to = dayAfter(from, minDays);
  if (from === to) from = dayAfter(to, -1);
  const length = daysFrom(from, to);
  const at = (day: string) => daysFrom(from, day) / length;
  const candidates: DayLabel[] = [
    { day: today, at: at(today), today: true },
    { day: from, at: 0, today: false },
    { day: to, at: 1, today: false },
    ...days.map((day) => ({ day, at: at(day), today: false })),
  ];
  const labels: DayLabel[] = [];
  for (const candidate of candidates) {
    if (labels.some((kept) => kept.day === candidate.day || Math.abs(kept.at - candidate.at) < minGap)) continue;
    labels.push(candidate);
  }
  labels.sort((a, b) => a.at - b.at);
  return { from, to, today: at(today), marks: dues.map((due) => (due === null ? null : at(due))), labels };
}

/** The days from today to `ahead` days on, each with the promises due that day, for a day with nothing. */
export function nextDays<P extends { due: string | null }>(today: string, promises: readonly P[], ahead: number): Array<{ day: string; promises: P[] }> {
  return Array.from({ length: ahead + 1 }, (_, offset) => {
    const day = dayAfter(today, offset);
    return { day, promises: promises.filter((promise) => promise.due === day) };
  });
}
