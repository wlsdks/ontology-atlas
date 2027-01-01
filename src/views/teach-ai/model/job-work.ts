import type { BlankQuestion, CaseResult, JobAnswer, JobEntry, JobFileProblem, JobRules, JobStop, LineRefusal, LinkedWork } from '@/shared/contract/organization';

import { TALK, type Talk } from './job-talk';
import { blankKey, copiedText } from './result-text';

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
  /** A person's try of it alone, with what they ask of it, until a result made with that comes. */
  single: { note: string | null } | null;
  /** The agent has it now. */
  redoing: boolean;
  /** Why its answer is not shown, when there is no earlier one to show. */
  held: LineRefusal | null;
  /** What the person typed in a blank that differs each time, by `blankKey`. */
  filled: Readonly<Record<string, string>>;
  /** The text a person copied last; the case is copied while it still says that. */
  copied: string | null;
}

export interface WorkRun {
  startedAt: number;
  /** When the agent began the case it has now. */
  caseAt: number;
  /** The agent program's first download, in megabytes. */
  downloadedMb: number | null;
  /** The cases it does, with those that joined it, each once. */
  cases: readonly number[];
  /** The cases that wait their turn, in order. */
  queue: readonly number[];
}

/** The panel a person opened over the question: a wrong result, a rule to correct, or a new one. */
export type OpenPanel = { kind: 'wrong'; caseId: number } | { kind: 'correct'; rule: number } | { kind: 'add' };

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

/** Why the agent makes no cases up for a job: it is not given to an AI, or it needs more than text. */
export type Declined = { kind: 'refused'; stop: JobStop } | { kind: 'needs'; thing: string };

export interface JobWork {
  id: string;
  name: string;
  /** The person's own sentence, until the job's file holds it. */
  sentence: string;
  /** `null` until something of the job is kept. */
  jobPath: string | null;
  /** What became of that file; the work on screen stays whatever it is. */
  file: 'there' | 'gone' | 'unreadable';
  /** What was wrong with it when it was last `unreadable`. */
  problem?: JobFileProblem;
  rules: JobRules | null;
  /** The work of the folder it is, as its file says or will say. */
  work: LinkedWork | null;
  /** A rule kept again under another name, in the same words: its number, and the one it had. */
  resigned: Readonly<Record<number, number>>;
  madeUp: boolean;
  cases: readonly TaughtCase[];
  /** Blanks answered here: none is asked about again before its case was done with the answer. */
  settled: Readonly<Record<string, Settled>>;
  /** Every blank asked about here, open or answered, once and under its first name: a later request uses that name. */
  named: readonly BlankQuestion[];
  /** Cases not done yet, or not done again. */
  left: readonly number[];
  run: WorkRun | null;
  /** The last run gave no answer for what is left. */
  failed: boolean;
  /** Why Atlas could not ask at all; `null` when the program gave no answer. Read only while `failed`. */
  refusal: unknown;
  /** The program's own words for it; `null` when it was never asked. Read only while `failed`. */
  noAnswer: NoAnswer | null;
  /** The sentence no cases were made up for, and why. */
  declined: { sentence: string; why: Declined } | null;
  /** What is open: a case, by its number, or the job's conversation; `null` while there is neither. */
  opened: number | typeof TALK | null;
  /** The conversation this job was handed over in, once a person opened one. */
  talk: Talk | null;
  /** The question of the open case that a person is asked now. */
  asked: OpenQuestion | null;
  panel: OpenPanel | null;
  /** Half-typed words, by `draftKey`. */
  drafts: Readonly<Record<string, string>>;
  /** Who decided one of those answers, when it was not the person who types, by the same key. */
  deciders: Readonly<Record<string, string>>;
  field: string;
  /** A text with blank lines is cut there into cases; else it is one. */
  split: boolean;
  /** The person opened the field over the list. */
  fieldOpen: boolean;
  /** The results of earlier presses are unfolded. */
  earlierOpen: boolean;
}

export const newWork = (id: string, name: string, jobPath: string | null, split = false): JobWork => ({
  id, name, jobPath, file: 'there', split, sentence: '', rules: null, work: null, resigned: {}, madeUp: false, cases: [], settled: {}, named: [], left: [], run: null, failed: false, refusal: null, noAnswer: null, declined: null,
  opened: null, talk: null, asked: null, panel: null, drafts: {}, deciders: {}, field: '', fieldOpen: false, earlierOpen: false,
});

/** Nothing was handed over in the job yet: no case, and no conversation. */
export const isAtRest = (work: Pick<JobWork, 'cases' | 'talk'>) => work.cases.length === 0 && work.talk === null;

/** The person's own sentence, as the job's file has it once it was read. */
export const sentenceOf = ({ rules, sentence }: Pick<JobWork, 'rules' | 'sentence'>) => rules?.rules.find((rule) => rule.isJobSentence)?.words ?? sentence;

/** The job's file as the rest of the app names a document. */
export const slugOfJob = (jobPath: string) => jobPath.replace(/\.md$/u, '');

export const newCase = (id: number, text: string, press = 0): TaughtCase => ({
  id, text, press, result: null, was: null, given: {}, single: null, redoing: false, held: null, filled: {}, copied: null,
});

export const draftKey = (panel: OpenPanel | { kind: 'ask'; key: string }): string => {
  switch (panel.kind) {
    case 'ask': return `ask:${panel.key}`;
    case 'wrong': return `wrong:${panel.caseId}`;
    case 'correct': return `correct:${panel.rule}`;
    case 'add': return 'add';
  }
};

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

const waitingIn = (work: Asking, one: TaughtCase) => (one.result?.questions ?? []).filter((question) => stands(work, one, question));

/** Every question that waits in the latest cases, the one of the most cases first, then by where it stands. */
export function openQuestions(work: Asking): OpenQuestion[] {
  const found = new Map<string, { question: OpenQuestion; cases: number }>();
  for (const question of latestCases(work).flatMap((one) => waitingIn(work, one))) {
    const held = found.get(question.key);
    if (held) held.cases += 1;
    else found.set(question.key, { question, cases: 1 });
  }
  return [...found.values()].sort((a, b) => b.cases - a.cases).map(({ question }) => question);
}

/** The questions of one result that wait, in the order of `openQuestions`. */
export function questionsOf(work: Asking, one: TaughtCase): OpenQuestion[] {
  const waiting = waitingIn(work, one);
  if (waiting.length < 2) return waiting;
  const order = openQuestions(work).map(({ key }) => key);
  const place = ({ key }: OpenQuestion) => (order.includes(key) ? order.indexOf(key) : order.length);
  return waiting.sort((a, b) => place(a) - place(b));
}

export const openedCase = (work: Pick<JobWork, 'cases' | 'opened'>): TaughtCase | null => work.cases.find((one) => one.id === work.opened) ?? null;

/**
 * One case is open, with one of its own questions. Neither moves for what arrives elsewhere: the case
 * stays while it is in the list, the question while it waits or a person is typing its answer.
 */
export function withOneOpen(work: JobWork): JobWork {
  if (work.opened === TALK && work.talk) return work.asked === null ? work : { ...work, asked: null };
  const one = openedCase(work) ?? latestCases(work)[0] ?? null;
  const opened = one?.id ?? null;
  const waiting = one ? questionsOf(work, one) : [];
  const { asked } = work;
  const isTyped = asked !== null && opened === work.opened && (work.drafts[draftKey({ kind: 'ask', key: asked.key })] ?? '').trim() !== '';
  const next = waiting.find(({ key }) => key === asked?.key) ?? (isTyped ? asked : waiting[0] ?? null);
  return opened === work.opened && next === asked ? work : { ...work, opened, asked: next };
}

/** The case `id` open, with `question` of it when a blank was pressed. What was typed about another case stays with that one. */
export const withOpened = (work: JobWork, id: number, question: OpenQuestion | null = null): JobWork =>
  withOneOpen({ ...work, opened: id, asked: question ?? (id === work.opened ? work.asked : null), panel: question || work.panel?.kind === 'wrong' ? null : work.panel });

/** The question whose words stand under `typedKey` is asked again, unless a person is typing the answer to another. */
export function withAskedAgain(work: JobWork, typedKey: string): JobWork {
  const one = openedCase(work);
  const again = one && questionsOf(work, one).find(({ key }) => draftKey({ kind: 'ask', key }) === typedKey);
  const isTyping = work.asked !== null && (work.drafts[draftKey({ kind: 'ask', key: work.asked.key })] ?? '').trim() !== '';
  return again && !isTyping ? { ...work, asked: again } : work;
}

/** What stands in a blank of `one`'s result. */
export type BlankLook = { kind: 'given'; words: string } | { kind: 'asked' } | { kind: 'waits'; question: OpenQuestion } | { kind: 'fill'; words: string | null };

export function blankLook(work: JobWork, one: TaughtCase, key: string): BlankLook {
  const given = one.given[key];
  if (given !== undefined) return { kind: 'given', words: given };
  const question = one.result?.questions.find((held) => held.key === key);
  if (question && stands(work, one, question)) {
    const isAsked = work.panel?.kind !== 'wrong' && work.opened === one.id && work.asked?.key === key;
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
export const isQueued = (work: JobWork, one: TaughtCase) => work.run?.queue.includes(one.id) ?? false;

/** Whether a result stands that was to be done again and was not: the run stopped or failed first, or it is of an earlier press. */
export const waitsForRedo = (work: JobWork, one: TaughtCase) =>
  one.result !== null && !one.redoing && !isQueued(work, one) && (work.left.includes(one.id) || Object.keys(one.given).length > 0);

/** The made-up cases a first run answers. */
export const MADE_UP_CASES = 4;

export type Progress = { done: number; of: number };

/** How many of its cases a run is through; `null` while none goes. One that waits to be done again is not done. */
export function progressOf({ run, cases }: Pick<JobWork, 'run' | 'cases'>): Progress | null {
  if (!run) return null;
  const through = cases.filter((one) => run.cases.includes(one.id) && !one.redoing && !run.queue.includes(one.id));
  return { done: through.length, of: run.cases.length };
}

/** How far the latest press is while nothing does the rest of it. */
export function progressLeft(work: Pick<JobWork, 'cases' | 'left'>): Progress {
  const cases = latestCases(work);
  return { done: cases.filter((one) => !work.left.includes(one.id)).length, of: cases.length };
}

/** `words` typed in a blank of the case `id`; none empties it. */
export const withFilled = (work: JobWork, id: number, key: string, words: string): JobWork => ({
  ...work, cases: work.cases.map((one) => (one.id === id ? { ...one, filled: words ? { ...one.filled, [key]: words } : without(one.filled, key) } : one)),
});

/** The result of `one` as it is copied; `null` before it has one. */
export const textToCopy = (work: JobWork, one: TaughtCase) => one.result && copiedText(one.result.text, (key) => wordsInBlank(work, one, key));

export const withCopied = (work: JobWork, id: number, text: string): JobWork => ({
  ...work, cases: work.cases.map((one) => (one.id === id ? { ...one, copied: text } : one)),
});

export const isCopied = (work: JobWork, one: TaughtCase) => one.copied !== null && one.copied === textToCopy(work, one);

/** The case to go to after the open one, one to copy or a made-up one that asks: the nearest below it among the latest, then from the top. */
export function nextCase(work: JobWork): TaughtCase | null {
  const cases = latestCases(work);
  const at = cases.findIndex((one) => one.id === work.opened);
  return [...cases.slice(at + 1), ...cases.slice(0, Math.max(at, 0))].find((one) => (work.madeUp ? caseState(work, one).kind === 'asks' : one.result !== null && !isCopied(work, one))) ?? null;
}

/** How a case stands: one state each, which its row and its letter both say. */
export type CaseState =
  /** The agent is on it since `since`; `again` when a result stands meanwhile. */
  | { kind: 'writing'; since: number; again: boolean }
  /** Its turn in the run is still to come. */
  | { kind: 'waiting' }
  /** It was to be done, or done again with an answer, and no run does it. */
  | { kind: 'left' }
  | { kind: 'held'; why: LineRefusal }
  | { kind: 'asks'; count: number }
  | { kind: 'copied' }
  | { kind: 'doubt' }
  /** Only blanks that differ each time are empty; a made-up case is done with them. */
  | { kind: 'fill' }
  | { kind: 'done' };

export function caseState(work: JobWork, one: TaughtCase): CaseState {
  // The agent does the cases it has in order and does not say which one it is on.
  if (work.run && one.redoing && work.cases.find((other) => other.redoing) === one) return { kind: 'writing', since: work.run.caseAt, again: one.result !== null };
  if (one.redoing || isQueued(work, one)) return { kind: 'waiting' };
  if (one.held) return { kind: 'held', why: one.held };
  if (one.result === null || waitsForRedo(work, one)) return { kind: 'left' };
  const count = waitingIn(work, one).length;
  if (count > 0) return { kind: 'asks', count };
  if (isCopied(work, one)) return { kind: 'copied' };
  if (one.result.doubt) return { kind: 'doubt' };
  return { kind: !work.madeUp && hasOpenBlank(work, one) ? 'fill' : 'done' };
}

/** Whether a blank of the result still holds nothing. */
export const hasOpenBlank = (work: JobWork, one: TaughtCase) =>
  Object.keys(one.result?.ends ?? {}).some((key) => wordsInBlank(work, one, key) === null);

/**
 * Whether a blank is settled once or filled in each time: as it was first called here, since a run may
 * call the same blank one thing and the next one another. A rule about it that the answer was made under
 * may have changed that: then only what was made under the same rule counts, and an end by it is believed.
 */
function endOf(work: JobWork, key: string, said: 'decide' | 'fill', rule: JobEntry | null): 'decide' | 'fill' {
  if (rule && said === 'fill') return said;
  return work.cases.find(({ result }) => result?.ends[key] && (!rule || ruleSent(work, key, result.rules)))?.result?.ends[key] ?? said;
}

/** The case `id` with its new result in place. A made-up case the page does not hold yet joins it. */
export function withResult(work: JobWork, id: number, done: CaseResult, { questions, rules }: Pick<JobAnswer, 'questions' | 'rules'>): JobWork {
  const held = work.cases.find((one) => one.id === id) ?? newCase(id, done.madeUp ?? '');
  const ends: Record<string, 'decide' | 'fill'> = {};
  const open: OpenQuestion[] = [];
  for (const blank of done.blanks) {
    const key = blankKey(blank.name);
    if (ends[key]) continue;
    const written = questions.find((question) => blankKey(question.about) === key);
    const disagree = written?.disagree ?? [];
    // Two rules that disagree are news, whatever the blank was before.
    const rule = disagree.length > 1 ? null : ruleSent(work, key, rules);
    const end = disagree.length > 1 ? 'decide' : endOf(work, key, blank.end, rule);
    // One an answer did not settle is the same question again.
    const question = rule?.question ?? written?.question ?? work.cases.flatMap((one) => one.result?.questions ?? []).find((asked) => asked.key === key)?.question;
    ends[key] = end === 'decide' && question ? 'decide' : 'fill';
    if (end === 'decide' && question) open.push({ key, about: blank.name, question, disagree });
  }
  const now: TaughtCase = {
    ...held,
    result: { text: done.text, ends, questions: open, doubt: done.doubt, used: done.used, rules },
    was: held.result?.text ?? null,
    given: {},
    // One asked for while this was on its way is still to come.
    single: isQueued(work, held) ? held.single : null,
    redoing: false,
    held: null,
  };
  const cases = [...work.cases.filter((one) => one.id !== id), now].sort((a, b) => a.id - b.id);
  const names = new Set(work.named.map(({ about }) => blankKey(about)));
  const named = [...work.named, ...open.filter(({ key }) => !names.has(key)).map(({ about, question }) => ({ about, question }))];
  return { ...work, cases, named, left: work.left.filter((left) => left !== id) };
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
  return { ...withoutDraft(work, draftKey({ kind: 'ask', key })), cases, settled: { ...work.settled, [key]: settled } };
}

/** What a kept answer may change on screen. */
export type BeforeKeep = Pick<JobWork, 'cases' | 'settled' | 'left'>;

/**
 * The results as they stood before a keep that was taken back, word for word. What a person typed in a
 * blank since stays, as does what they asked of one case, and so does every case that had no result then.
 */
export function asBefore(work: JobWork, before: BeforeKeep): JobWork {
  const stood = new Map(before.cases.filter((one) => one.result !== null).map((one) => [one.id, one]));
  const cases = work.cases.map((one) => {
    const was = stood.get(one.id);
    return was ? { ...was, was: null, redoing: false, filled: one.filled, single: one.single } : one;
  });
  const undone = new Set(before.left);
  const left = cases.filter((one) => (stood.has(one.id) && one.single === null ? undone.has(one.id) : (one.result === null || one.single !== null) && work.left.includes(one.id))).map((one) => one.id);
  return { ...work, cases, left, settled: before.settled };
}

export function without<Value>(from: Readonly<Record<string, Value>>, key: string): Readonly<Record<string, Value>> {
  if (!(key in from)) return from;
  const { [key]: _gone, ...rest } = from;
  return rest;
}

/** Without what was half-typed under `key`, and whose word it was. */
export const withoutDraft = (work: JobWork, key: string): JobWork => ({ ...work, drafts: without(work.drafts, key), deciders: without(work.deciders, key) });

/** `name` decided the answer under `key`; `null` gives it back to the person who types. */
export const withDecider = (work: JobWork, key: string, name: string | null): JobWork =>
  ({ ...work, deciders: name === null ? without(work.deciders, key) : { ...work.deciders, [key]: name } });

/** Results on screen, nothing running, nothing left over and nothing to ask. */
export const nothingLeftToAsk = (work: JobWork) =>
  work.run === null && work.left.length === 0 && !work.failed && work.cases.length > 0 && openQuestions(work).length === 0;
