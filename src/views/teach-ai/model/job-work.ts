import type { CaseResult, JobAnswer, JobEntry, JobRules, LineRefusal } from '@/shared/contract/organization';

import { blankKey } from './result-text';

/** What is on screen of one job, as plain values: its cases, what each waits for, and what a person typed. */

export interface OpenQuestion {
  /** The blank it settles (`blankKey`). */
  key: string;
  /** The blank's name as the result has it. */
  about: string;
  question: string;
  /** The rules that say different things about it, by number. */
  disagree: readonly number[];
}

interface DoneCase {
  text: string;
  /** For each blank, by `blankKey`, whether it is settled once or filled in each time. */
  ends: Readonly<Record<string, 'decide' | 'fill'>>;
  questions: readonly OpenQuestion[];
  doubt: string | null;
  /** The rules it rests on, by number. */
  used: readonly number[];
  /** The rules it was made under, by number, as the answer it came with said. */
  rules: readonly number[];
}

export interface TaughtCase {
  /** Its number on the page, which a request to do it again carries. */
  id: number;
  text: string;
  /** Which press handed it over; the latest is the highest. */
  press: number;
  result: DoneCase | null;
  /** The text before the last answer, for the words that changed. */
  was: string | null;
  /** The person's words for a blank of a result that was not redone since, by `blankKey`. */
  given: Readonly<Record<string, string>>;
  /** The agent has it now. */
  redoing: boolean;
  /** Why its answer is not shown, when there is no earlier one to show. */
  held: LineRefusal | null;
  /** What the person typed in a blank that differs each time, by `blankKey`. */
  filled: Readonly<Record<string, string>>;
}

/** A case to do again. `single` is a person's try of it alone, with what they ask of it. */
export interface ToDo {
  id: number;
  single: { note: string | null } | null;
}

export interface WorkRun {
  startedAt: number;
  /** The agent program's first download, in megabytes. */
  downloadedMb: number | null;
  /** The cases it does, with those that joined it, each once. */
  cases: readonly number[];
  /** What waits its turn, in order. */
  queue: readonly ToDo[];
  /** The job's first run, which makes its cases up. */
  isFirst: boolean;
}

/** The panel a person opened over the question: a wrong result, or a rule to correct. */
export type OpenPanel = { kind: 'wrong'; caseId: number } | { kind: 'correct'; rule: number };

/** How a blank was settled here: with words, or as one that differs each time. */
export type Settled = { words: string } | 'differs';

/** A run the program gave no answer to, in the program's own words. */
export interface NoAnswer {
  runtimeId: string;
  /** What the turn failed with; empty when it ended by itself and only the answer was missing. */
  error: string;
  /** The program's lines that were no part of an answer. */
  lines: readonly string[];
}

export interface JobWork {
  id: string;
  name: string;
  /** The person's own sentence, until the job's file holds it. */
  sentence: string;
  /** `null` until something of the job is kept. */
  jobPath: string | null;
  /** What became of that file; the work on screen stays whatever it is. */
  file: 'there' | 'gone' | 'unreadable';
  rules: JobRules | null;
  /** A rule kept again under another name, in the same words: its number, and the one it had. */
  resigned: Readonly<Record<number, number>>;
  madeUp: boolean;
  cases: readonly TaughtCase[];
  /** Blanks answered here: none is asked about again before its case was done with the answer. */
  settled: Readonly<Record<string, Settled>>;
  /** Cases not done yet, or not done again. */
  left: readonly number[];
  run: WorkRun | null;
  /** The last run gave no answer for what is left. */
  failed: boolean;
  /** Why Atlas could not ask at all; `null` when the program gave no answer. Read only while `failed`. */
  refusal: unknown;
  /** The program's own words for it; `null` when it was never asked. Read only while `failed`. */
  noAnswer: NoAnswer | null;
  /** The question that is open, and the case whose result it stands in. */
  asked: (OpenQuestion & { caseId: number }) | null;
  panel: OpenPanel | null;
  /** Half-typed words, by `draftKey`. */
  drafts: Readonly<Record<string, string>>;
  field: string;
  /** A text with blank lines is cut there into cases; else it is one. */
  split: boolean;
  /** The person opened the field over made-up cases. */
  fieldOpen: boolean;
  /** The results of earlier presses are unfolded. */
  earlierOpen: boolean;
  rulesOpen: boolean;
}

export const newWork = (id: string, name: string, jobPath: string | null, split = false): JobWork => ({
  id, name, jobPath, file: 'there', split, sentence: '', rules: null, resigned: {}, madeUp: false, cases: [], settled: {}, left: [], run: null, failed: false, refusal: null, noAnswer: null,
  asked: null, panel: null, drafts: {}, field: '', fieldOpen: false, earlierOpen: false, rulesOpen: jobPath !== null,
});

/** The job's file as the rest of the app names a document. */
export const slugOfJob = (jobPath: string) => jobPath.replace(/\.md$/u, '');

export const newCase = (id: number, text: string, press = 0): TaughtCase => ({
  id, text, press, result: null, was: null, given: {}, redoing: false, held: null, filled: {},
});

export const draftKey = (panel: OpenPanel | { kind: 'ask'; key: string }): string => {
  if (panel.kind === 'ask') return `ask:${panel.key}`;
  return panel.kind === 'wrong' ? `wrong:${panel.caseId}` : `correct:${panel.rule}`;
};

/** Among the drafts: the name typed in the panel of `key`, while no name signs yet. */
export const whoKey = (key: string) => `who:${key}`;

/** The key under which the press that keeps a whole job holds its name. */
export const JOB_NAME_DRAFT = 'job';

/** The drafts without what was typed in the panel of `key`. */
export const withoutDraft = (drafts: JobWork['drafts'], key: string) => without(without(drafts, key), whoKey(key));

/** The cases of the latest press: the ones a question, a new rule and the count of results are about. */
export function latestCases({ cases }: Pick<JobWork, 'cases'>): readonly TaughtCase[] {
  const press = Math.max(...cases.map((one) => one.press));
  return cases.filter((one) => one.press === press);
}

/** The cases of every press before it, the newest press first. Nothing does them again but a press of their own. */
export function earlierCases({ cases }: Pick<JobWork, 'cases'>): readonly TaughtCase[] {
  const press = Math.max(...cases.map((one) => one.press));
  return cases.filter((one) => one.press !== press).sort((a, b) => b.press - a.press || a.id - b.id);
}

/** The rule about the blank `key` that a result made under the rules `sent` had. */
function ruleSent({ rules, resigned }: Pick<JobWork, 'rules' | 'resigned'>, key: string, sent: readonly number[]): JobEntry | null {
  const rule = rules?.rules.findLast((entry) => !entry.isJobSentence && blankKey(entry.about) === key);
  for (let number = rule?.number; number !== undefined; number = resigned[number]) if (sent.includes(number)) return rule!;
  return null;
}

/** The rule that was to settle the blank `key` and did not: the result was made under it and asks still. */
export function unsettledBy(work: Pick<JobWork, 'rules' | 'resigned' | 'settled'>, one: TaughtCase, key: string): JobEntry | null {
  const question = one.result?.questions.find((held) => held.key === key);
  // Rules that disagree are asked about by themselves.
  if (!question || question.disagree.length > 1 || work.settled[key] === 'differs') return null;
  return ruleSent(work, key, one.result!.rules);
}

type Asking = Pick<JobWork, 'cases' | 'settled' | 'rules' | 'resigned'>;

/** Whether a question still waits: also after an answer, when rules disagree or the answer did not settle it. */
const stands = (work: Asking, one: TaughtCase, question: OpenQuestion) =>
  one.given[question.key] === undefined
  && (work.settled[question.key] === undefined || question.disagree.length > 1 || unsettledBy(work, one, question.key) !== null);

/** Every question that waits, the one of the most cases first, then by where it stands. */
export function openQuestions(work: Asking): OpenQuestion[] {
  const found = new Map<string, { question: OpenQuestion; cases: number }>();
  for (const one of latestCases(work)) {
    for (const question of one.result?.questions ?? []) {
      if (!stands(work, one, question)) continue;
      const held = found.get(question.key);
      if (held) held.cases += 1;
      else found.set(question.key, { question, cases: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.cases - a.cases).map(({ question }) => question);
}

/** `question` open in the first case that waits for it. */
export function askedAt(work: JobWork, question: OpenQuestion): JobWork['asked'] {
  const home = latestCases(work).find((one) => one.result?.questions.some((held) => held.key === question.key && stands(work, one, held)));
  return home ? { ...question, caseId: home.id } : null;
}

/** The open question as it is while it waits or a person is typing its answer, else the next one. */
export function withQuestion(work: JobWork): JobWork {
  const questions = openQuestions(work);
  const { asked } = work;
  const home = asked && work.cases.find((one) => one.id === asked.caseId);
  const waits = home?.result?.questions.some((question) => question.key === asked?.key && stands(work, home, question));
  if (asked && (waits || questions.some(({ key }) => key === asked.key) || (work.drafts[draftKey({ kind: 'ask', key: asked.key })] ?? '').trim())) return work;
  const next = questions[0];
  const opened = next ? askedAt(work, next) : null;
  return asked === null && opened === null ? work : { ...work, asked: opened };
}

/** What stands in a blank of `one`'s result. */
export type BlankLook = { kind: 'given'; words: string } | { kind: 'asked' } | { kind: 'waits'; question: OpenQuestion } | { kind: 'fill'; words: string | null };

export function blankLook(work: JobWork, one: TaughtCase, key: string): BlankLook {
  const given = one.given[key];
  if (given !== undefined) return { kind: 'given', words: given };
  const question = one.result?.questions.find((held) => held.key === key);
  if (question && stands(work, one, question)) {
    // One question stands in all the latest results; in an earlier one it is that result's alone.
    const isAsked = work.panel === null && work.asked?.key === key
      && (work.asked.caseId === one.id || [work.asked.caseId, one.id].every((id) => latestCases(work).some((other) => other.id === id)));
    return isAsked ? { kind: 'asked' } : { kind: 'waits', question };
  }
  const settled = work.settled[key];
  if (question && settled !== undefined && settled !== 'differs') return { kind: 'given', words: settled.words };
  return { kind: 'fill', words: one.filled[key] ?? null };
}

/**
 * The words that stand in a blank and go with a copy: only those typed for this one case. An answer is
 * words for the staff ("three orders or more"), and no part of the result until the case is done again.
 */
export function wordsInBlank(work: JobWork, one: TaughtCase, key: string): string | null {
  const look = blankLook(work, one, key);
  return look.kind === 'fill' ? look.words : null;
}

/** Whether a case waits its turn behind what the agent does now. */
export const isQueued = (work: JobWork, one: TaughtCase) => work.run?.queue.some(({ id }) => id === one.id) ?? false;

/** Whether a result stands that was to be done again and was not: the run stopped or failed first, or it is of an earlier press. */
export const waitsForRedo = (work: JobWork, one: TaughtCase) =>
  one.result !== null && !one.redoing && !isQueued(work, one) && (work.left.includes(one.id) || Object.keys(one.given).length > 0);

/** The made-up cases a first run answers. */
export const MADE_UP_CASES = 4;

export type Progress = { done: number; of: number };

/** How many of its cases a run is through; `null` while none goes. One that waits to be done again is not done. */
export function progressOf({ run, cases }: Pick<JobWork, 'run' | 'cases'>): Progress | null {
  if (!run) return null;
  const waiting = new Set(run.queue.map(({ id }) => id));
  const through = cases.filter((one) => run.cases.includes(one.id) && !one.redoing && !waiting.has(one.id));
  return { done: through.length, of: run.cases.length };
}

/** Whether a blank of the result still holds nothing. */
export const hasOpenBlank = (work: JobWork, one: TaughtCase) =>
  Object.keys(one.result?.ends ?? {}).some((key) => wordsInBlank(work, one, key) === null);

/**
 * The first end a blank was given here stands, with its question: a run may call the same blank one
 * that differs each time and the next one a thing to ask.
 */
function firstEnds(work: JobWork) {
  const ends = new Map<string, 'decide' | 'fill'>();
  const asked = new Map<string, OpenQuestion>();
  for (const one of work.cases) {
    for (const [key, end] of Object.entries(one.result?.ends ?? {})) if (!ends.has(key)) ends.set(key, end);
    for (const question of one.result?.questions ?? []) if (!asked.has(question.key)) asked.set(question.key, question);
  }
  return { ends, asked };
}

/** The case `id` with its new result in place. A made-up case the page does not hold yet joins it. */
export function withResult(work: JobWork, id: number, done: CaseResult, { questions, rules }: Pick<JobAnswer, 'questions' | 'rules'>): JobWork {
  const held = work.cases.find((one) => one.id === id) ?? newCase(id, done.madeUp ?? '');
  const { ends: known, asked } = firstEnds(work);
  const ends: Record<string, 'decide' | 'fill'> = {};
  const open: OpenQuestion[] = [];
  for (const blank of done.blanks) {
    const key = blankKey(blank.name);
    if (ends[key]) continue;
    const written = questions.find((question) => blankKey(question.about) === key);
    const disagree = written?.disagree ?? [];
    // Two rules that disagree are news, whatever the blank was before.
    const end = disagree.length > 1 ? 'decide' : known.get(key) ?? blank.end;
    // One an answer did not settle is the same question again.
    const before = disagree.length > 1 ? null : ruleSent(work, key, rules)?.question;
    const question = before ?? written?.question ?? asked.get(key)?.question;
    ends[key] = end === 'decide' && question ? 'decide' : 'fill';
    if (end === 'decide' && question) open.push({ key, about: blank.name, question, disagree });
  }
  const now: TaughtCase = {
    ...held,
    result: { text: done.text, ends, questions: open, doubt: done.doubt, used: done.used, rules },
    was: held.result?.text ?? null,
    given: {},
    redoing: false,
    held: null,
  };
  const cases = [...work.cases.filter((one) => one.id !== id), now].sort((a, b) => a.id - b.id);
  return withQuestion({ ...work, cases, left: work.left.filter((left) => left !== id) });
}

/** What was said changes a result that waits for `blank` or rests on `rule`, or every one. */
export interface Touch {
  all?: boolean;
  blank?: string | null;
  rule?: number | null;
}

export const isTouched = ({ result }: Pick<TaughtCase, 'result'>, { all = false, blank = null, rule = null }: Touch) =>
  result !== null && (all || (rule !== null && result.used.includes(rule)) || result.questions.some(({ key }) => key === blank));

/** An answer to the blank `key` stands at once in every result that waits for it. */
export function withAnswer(work: JobWork, key: string, settled: Settled): JobWork {
  const cases = work.cases.map((one) => ({
    ...one, was: null, given: settled !== 'differs' && isTouched(one, { blank: key }) ? { ...one.given, [key]: settled.words } : one.given,
  }));
  const drafts = withoutDraft(work.drafts, draftKey({ kind: 'ask', key }));
  return withQuestion({ ...work, cases, drafts, settled: { ...work.settled, [key]: settled }, asked: work.asked?.key === key ? null : work.asked });
}

/** What a kept answer may change on screen. */
export type BeforeKeep = Pick<JobWork, 'cases' | 'settled' | 'left'>;

/**
 * The results as they stood before a keep that was taken back, word for word. What a person typed in a
 * blank since stays, and so does every case that had no result then.
 */
export function asBefore(work: JobWork, before: BeforeKeep): JobWork {
  const stood = new Map(before.cases.filter((one) => one.result !== null).map((one) => [one.id, one]));
  const cases = work.cases.map((one) => {
    const was = stood.get(one.id);
    return was ? { ...was, was: null, redoing: false, filled: one.filled } : one;
  });
  const undone = new Set(before.left);
  const left = cases.filter((one) => (stood.has(one.id) ? undone.has(one.id) : one.result === null && work.left.includes(one.id))).map((one) => one.id);
  return withQuestion({ ...work, cases, left, settled: before.settled });
}

export function without<Value>(from: Readonly<Record<string, Value>>, key: string): Readonly<Record<string, Value>> {
  if (!(key in from)) return from;
  const { [key]: _gone, ...rest } = from;
  return rest;
}

/** Results on screen, nothing running, nothing left over and nothing to ask. */
export const nothingLeftToAsk = (work: JobWork) =>
  work.run === null && work.left.length === 0 && !work.failed && work.cases.length > 0 && work.asked === null;
