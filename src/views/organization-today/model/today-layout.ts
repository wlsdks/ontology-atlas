import type {
  CertaintyStep,
  OrganizationDocumentRef,
  OrganizationRisk,
  OrganizationToday,
  RiskKind,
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

/**
 * The parts of the one sentence that says why a risk matters, one shape per kind of sentence, every
 * part one of the risk's own values: what it is about, the relation in question, what rests on it
 * and how many, the answers that differ. The words put them into one message per shape and locale.
 */
export type RiskSentence =
  | { kind: 'late'; subject: string; days: number }
  | { kind: 'soon'; subject: string; days: number }
  | { kind: 'unknown'; subject: string; works: string; more: number; says: string }
  | { kind: 'differ'; subject: string; works: string; more: number; says: string; answers: string[] }
  | { kind: 'opposedBy'; subject: string; opposers: string[] }
  | { kind: 'pulls'; subject: string; other: string }
  | { kind: 'oneSeat'; subject: string; count: number }
  | { kind: 'thin'; subject: string; count: number; says: string; answer: string };

const titleOf = (ref: OrganizationDocumentRef | undefined) => (ref ? ref.title || ref.slug : '');

/**
 * Why `risk` matters, as the parts of one sentence; `null` when the risk lacks a part its sentence
 * needs. A place on the path whose accounts differ says so before one nobody answers.
 */
export function riskSentence(risk: OrganizationRisk): RiskSentence | null {
  const [first, ...rest] = risk.about;
  const subject = titleOf(first);
  if (!first) return null;
  switch (risk.kind) {
    case 'blocked':
      if (risk.daysLate !== null) return { kind: 'late', subject, days: risk.daysLate };
      return risk.daysUntil === null ? null : { kind: 'soon', subject, days: risk.daysUntil };
    case 'differingOnPath': {
      const [work, ...more] = rest;
      if (!work) return null;
      const place = { subject, works: titleOf(work), more: more.length };
      const differing = risk.reasons.filter((reason) => reason.step === 'differ' && reason.answer !== null);
      // One place may differ in more than one relation: the sentence names one, so only that one's answers stand in it.
      const said = differing.filter((reason) => reason.says === differing[0]!.says);
      if (said.length > 1) return { kind: 'differ', ...place, says: said[0]!.says, answers: said.map((reason) => reason.answer!) };
      const unknown = risk.reasons.find((reason) => reason.answer === null);
      return unknown ? { kind: 'unknown', ...place, says: unknown.says } : null;
    }
    case 'opposed': {
      const other = rest[0];
      if (other) return { kind: 'pulls', subject, other: titleOf(other) };
      const opposers = risk.reasons.flatMap((reason) => (reason.answer === null ? [] : [reason.answer]));
      return opposers.length > 0 ? { kind: 'opposedBy', subject, opposers } : null;
    }
    case 'oneSeat':
      return rest.length > 0 ? { kind: 'oneSeat', subject, count: rest.length } : null;
    case 'thinLoadBearing': {
      const thin = risk.reasons.find((reason) => reason.step === 'thin' && reason.answer !== null);
      return thin ? { kind: 'thin', subject, count: risk.linkedFrom, says: thin.says, answer: thin.answer! } : null;
    }
  }
}

/** The name a risk's kind goes by: a blocked promise not yet past due is named as due soon, not as late. */
export function riskLabel(risk: OrganizationRisk): RiskKind | 'blockedSoon' {
  return risk.kind === 'blocked' && risk.daysLate === null ? 'blockedSoon' : risk.kind;
}

/** The next move a risk's sentence ends with: the seats to ask, the person themselves, or none computed. */
export type RiskNext = { kind: 'ask'; seats: string[] } | { kind: 'yours' } | null;

export function riskNext(risk: OrganizationRisk): RiskNext {
  if (risk.ask.length > 0) return { kind: 'ask', seats: risk.ask.map(titleOf) };
  return risk.mine ? { kind: 'yours' } : null;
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

/** Which wording a promise's parties take: both sides, or the side no source has named said in words instead of an arrow to nothing. */
export type PartiesWording = 'parties' | 'partiesNoReceiver' | 'partiesNoGiver' | 'partiesUnknown';

export function partiesWording(givers: number, receivers: number): PartiesWording {
  if (givers > 0 && receivers > 0) return 'parties';
  if (givers > 0) return 'partiesNoReceiver';
  return receivers > 0 ? 'partiesNoGiver' : 'partiesUnknown';
}

type NewAnswer = OrganizationToday['new']['answers'][number];

/** One document's new answers, under its title once. */
export interface NewGroup {
  document: OrganizationDocumentRef;
  answers: NewAnswer[];
}

/** The crate's new answers by document, each document where its first answer stands, its answers in their order. */
export function newGroups(answers: readonly NewAnswer[]): NewGroup[] {
  const groups = new Map<string, NewGroup>();
  for (const answer of answers) {
    const group = groups.get(answer.document.slug);
    if (group) group.answers.push(answer);
    else groups.set(answer.document.slug, { document: answer.document, answers: [answer] });
  }
  return [...groups.values()];
}

type TodayQuestion = OrganizationToday['toAsk']['questions'][number];

/** The questions to ask others, and apart from them those asked of the person's own seat, each in the crate's order. */
export function splitQuestions(questions: readonly TodayQuestion[]): { toOthers: TodayQuestion[]; mine: TodayQuestion[] } {
  return { toOthers: questions.filter((question) => !question.mine), mine: questions.filter((question) => question.mine) };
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

/** The names and the relation `risk`'s sentence puts beside its subject, then whom to ask. */
function besideSubject(risk: OrganizationRisk, says: (relation: string) => string, names: (titles: readonly string[]) => string): string[] {
  const sentence = riskSentence(risk);
  const relation = sentence && 'says' in sentence ? says(sentence.says) : '';
  const others = sentence?.kind === 'opposedBy' ? sentence.opposers : risk.about.slice(1).map(titleOf);
  return [names(others), relation, names(risk.ask.map(titleOf))];
}

/** What tells `risk` from the others of `risks` whose row has the same title, kind and days; `null` where its row stands alone. */
export function riskApart(risk: OrganizationRisk, risks: readonly OrganizationRisk[], says: (relation: string) => string, names: (titles: readonly string[]) => string): string | null {
  const rowOf = (of: OrganizationRisk) => [titleOf(of.about[0]), riskLabel(of), of.daysLate].join('\u0000');
  const alike = risks.filter((other) => other !== risk && rowOf(other) === rowOf(risk));
  if (alike.length === 0) return null;
  const theirs = alike.map((other) => besideSubject(other, says, names));
  return besideSubject(risk, says, names).find((part, at) => part && theirs.every((parts) => parts[at] !== part)) ?? null;
}
