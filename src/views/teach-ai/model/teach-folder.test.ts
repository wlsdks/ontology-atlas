import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BlankQuestion, CaseAgain, CaseResult, JobAnswer, JobAsk, JobPrompt, JobQuestion, JobRules, LinkedWork } from '@/shared/contract/organization';
import { forClosedWindow } from '@/shared/lib/desktop-shell/closed-window';
import { clearKeptWords, holdsKeptWords } from '@/shared/lib/navigation/kept-words';
import { askForJob, takeJobRequest } from '@/shared/lib/organization/job-request';
import type { JobAnswerToKeep } from '@/shared/lib/organization/taught-jobs';

import {
  blankLook, caseState, earlierCases, isQueued, latestCases, nextCase, nothingLeftToAsk, openQuestions, progressOf, textToCopy, unsettledBy, waitsForRedo,
  withCopied, withFilled, withOpened, wordsInBlank, type JobWork, type Settled,
} from './job-work';
import { copiedText } from './result-text';
import { JobNameTaken, TeachFolder, type TeachCalls } from './teach-folder';

const waitFor = (check: () => void) => vi.waitFor(check, { interval: 1 });

/** Rust and the agent program are stand-ins: a line is the JSON of the answer read once it came. */

const preference = vi.hoisted(() => ({ signs: null as string | null, used: [] as string[], split: [] as string[] }));
vi.mock('@/shared/lib/preferences/taught-job-preference', () => ({
  composedPath: (path: string) => path.normalize('NFC'),
  readTaughtJobPreference: () => preference,
  keepSignature: (_: string, signs: string | null) => { preference.signs = signs; },
  noteJobSplit: (_: string, path: string, isSplit: boolean) => { preference.split = [...preference.split.filter((other) => other !== path), ...(isSplit ? [path] : [])]; },
  forgetJob: (_: string, path: string) => { preference.used = preference.used.filter((other) => other !== path); preference.split = preference.split.filter((other) => other !== path); },
  noteJobUsed: (_: string, path: string) => { preference.used = [path, ...preference.used.filter((other) => other !== path)]; },
}));

const OWNER = { decidedBy: 'Owner', typedBy: 'Owner' };

const ok = <Value>(value: Value) => Promise.resolve({ kind: 'ok' as const, value });
const RECEIPT = { created: [], changed: [] };

interface Turn { ask: Ask; say: (answer: Partial<JobAnswer>) => void; tell: (line: string) => void; warn: (line: string) => void; end: (outcome?: 'finished' | 'failed') => void; signal: AbortSignal }
type Ask = Extract<JobAsk, { kind: 'cases' }>['cases'] | { kind: 'first' };

function stage(files: Record<string, string[]> = {}) {
  const turns: Turn[] = [];
  const kept: JobAnswerToKeep[] = [];
  /** The work each file names, by the file's path. */
  const works: Record<string, LinkedWork> = {};
  const asks: Ask[] = [];
  /** The blanks each request of cases was told of. */
  const told: BlankQuestion[][] = [];
  const rulesOf = (jobPath: string): JobRules => ({
    jobPath, name: jobPath, notRead: [],
    rules: (files[jobPath] ?? []).map((words, at) => ({ number: at + 1, about: 'a', question: null, words, decidedBy: 'O', typedBy: 'O', day: '2026-12-24', isJobSentence: at === 0, replaces: null })),
  });
  const prompt = (cases: JobPrompt['cases'], rest = ''): JobPrompt => ({ prompt: String(asks.length - 1), run: 'r', cases, rest });
  const calls: TeachCalls = {
    now: () => 0,
    jobs: () => ok({ jobs: Object.keys(files).map((jobPath) => ({ jobPath, name: jobPath, lastDay: '2026-12-24', work: works[jobPath] ?? null })), notRead: [] }),
    job: (_, jobPath) => ok(rulesOf(jobPath)),
    first: () => { asks.push({ kind: 'first' }); return ok(prompt([])); },
    cases: (_, __, cases, named) => {
      asks.push(cases);
      told.push(named);
      if (cases.kind === 'again') return ok(prompt(cases.cases.map((one) => ({ ...one, note: one.note ?? null }))));
      const parts = cases.text.split('\n\n');
      return ok(prompt(parts.slice(0, 24).map((text, at) => ({ number: at + 1, text, note: null })), parts.slice(24).join('\n\n')));
    },
    read: (_, lines) => ok({ job: null, cases: [], questions: [], refusedLines: [], rules: [1], ...JSON.parse(lines.findLast((line) => line.startsWith('{'))!) }),
    keep: async (_, answer) => {
      kept.push(answer);
      const { job } = answer;
      const jobPath = job.kind === 'new' ? job.name : job.jobPath;
      const words = job.kind === 'correction' ? job.words : job.answer?.words;
      files[jobPath] = [...(files[jobPath] ?? (job.kind === 'new' ? [job.sentence] : [])), ...(words === undefined ? [] : [words])];
      return { jobPath, name: jobPath, number: files[jobPath].length, receipt: RECEIPT };
    },
    undo: async () => {
      const path = Object.keys(files).at(-1)!;
      files[path].pop();
      if (files[path].length === 1) delete files[path];
    },
    renamed: (_, jobPath, name) => ok({ name, before: jobPath, after: name }),
    linked: (_, jobPath, work) => ok({ before: jobPath, after: `${jobPath} ${work}` }),
    turn: (request, reports, signal) => new Promise<void>((resolve) => {
      const over = (end: Parameters<typeof reports.onEnd>[0]) => { reports.onEnd(end); resolve(); };
      signal.addEventListener('abort', () => over({ outcome: 'stopped' }));
      turns.push({
        ask: asks[Number(request.prompt)]!,
        say: (answer) => reports.onLine(JSON.stringify(answer)),
        tell: reports.onLine,
        warn: reports.onDiagnostic,
        end: (outcome = 'finished') => over(outcome === 'failed' ? { outcome, error: 'x' } : { outcome }),
        signal,
      });
    }),
  };
  const folder = new TeachFolder('/shop', calls);
  folder.handTo('claude-acp');
  const turn = async (at: number) => {
    await waitFor(() => expect(turns.length).toBeGreaterThan(at));
    return turns[at]!;
  };
  const work = () => folder.work(folder.get().open!)!;
  return { folder, calls, turns, turn, told, kept, files, works, work };
}

const result = (number: number, text: string, decide: string[] = [], fill: string[] = []): CaseResult => ({
  number, madeUp: `case ${number}`, text, used: [], doubt: null,
  blanks: [...decide.map((name) => ({ name, end: 'decide' as const })), ...fill.map((name) => ({ name, end: 'fill' as const }))],
});
const question = (about: string, disagree: number[] = []): JobQuestion => ({ about, question: `${about}?`, cases: [], disagree });
const JOB = { name: 'Quotes', stop: null, needs: null };
const againOf = (turn: Turn, number: number) => (turn.ask.kind === 'again' ? turn.ask.cases.find((one) => one.number === number) : undefined);
const numbersOf = (turn: Turn) => (turn.ask.kind === 'again' ? turn.ask.cases.map((one: CaseAgain) => one.number) : []);

const copied = (work: JobWork, at: number) => copiedText(work.cases[at]!.result!.text, (key) => wordsInBlank(work, work.cases[at]!, key));

/** A job that is kept, with real cases just handed over. */
async function pasted(texts: string[]) {
  const set = stage({ Quotes: ['Write quotes'] });
  await set.folder.arrive();
  const paste = (more: string[]) => {
    set.folder.setSplit(set.work().id, true);
    set.folder.update(set.work().id, (now) => ({ ...now, field: more.join('\n\n') }));
    void set.folder.doField(set.work().id);
  };
  paste(texts);
  return { ...set, paste };
}

/** A new job whose first run did two cases: both wait for the tax, the second for the price too. */
async function begun() {
  const set = stage();
  await set.folder.arrive();
  set.folder.typeFirst('Write quotes');
  void set.folder.begin();
  const first = await set.turn(0);
  first.say({ job: JOB, questions: [question('Price'), question('Tax')], cases: [result(1, '[[Tax]]', ['Tax']), result(2, '[[Price]] [[Tax]]', ['Price', 'Tax'])] });
  await waitFor(() => expect(set.folder.get().open).not.toBeNull());
  return { ...set, first };
}

/** The same, its first run at its end. */
async function tried() {
  const set = await begun();
  set.first.end();
  await waitFor(() => expect(set.work().run).toBeNull());
  return set;
}

beforeEach(() => {
  clearKeptWords();
  preference.signs = null;
  preference.used = [];
  preference.split = [];
});

describe('a new job', () => {
  it('opens with its first result and asks first what most cases wait for', async () => {
    const { work, first } = await begun();
    expect(work()).toMatchObject({ name: 'Quotes', sentence: 'Write quotes', madeUp: true, jobPath: null });
    expect(openQuestions(work()).map(({ about }) => about)).toEqual(['Tax', 'Price']);
    expect(work()).toMatchObject({ opened: 1, asked: { about: 'Tax' } });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(work().failed).toBe(false);
  });

  it.each([
    [{ stop: { why: 'It picks people.', instead: null } }, 'refused'],
    [{ needs: 'a table' }, 'needs'],
  ])('says why it is not begun, ends the run and waits for other words', async (job, kind) => {
    const { folder, turn } = stage();
    await folder.arrive();
    folder.typeFirst('Pick people');
    void folder.begin();
    const first = await turn(0);
    first.say({ job: { ...JOB, ...job } });
    await waitFor(() => expect(folder.get().first.trouble?.kind).toBe(kind));
    expect(first.signal.aborted).toBe(true);
    folder.typeFirst('Write letters');
    expect(folder.get().first).toMatchObject({ trouble: null, run: null });
  });

  it('keeps the text and says so when no answer comes', async () => {
    const { folder, turn } = stage();
    await folder.arrive();
    folder.typeFirst('Write quotes');
    void folder.begin();
    const first = await turn(0);
    first.warn('a warning');
    first.end('failed');
    await waitFor(() => expect(folder.get().first).toMatchObject({
      text: 'Write quotes', run: null, trouble: { kind: 'failed', noAnswer: { runtimeId: 'claude-acp', error: 'x', lines: ['a warning'] } },
    }));
  });

  it('keeps what the program said in place of an answer, and not its answers', async () => {
    const { first, work } = await begun();
    first.tell('I stopped here.');
    first.end('failed');
    await waitFor(() => expect(work()).toMatchObject({ failed: true, noAnswer: { error: 'x', lines: ['I stopped here.'] } }));
  });
});

describe('a job asked for on another screen', () => {
  const FILES = () => ({ Bookings: ['Answer'], Quotes: ['Write'] });
  /** The names of the open jobs a person would see, in order. */
  const seen = (folder: TeachFolder) => {
    const names: string[] = [];
    folder.subscribe(() => {
      const { open, adding } = folder.get();
      const name = adding ? 'adding' : open === null ? null : folder.work(open)!.name;
      if (name !== null && names.at(-1) !== name) names.push(name);
    });
    return names;
  };
  beforeEach(() => void takeJobRequest(''));

  it('opens first in a list that is held, with nothing else seen before it, and keeps what was typed for a new job', async () => {
    const { folder, work } = stage(FILES());
    await folder.arrive();
    expect(work().name).toBe('Bookings');
    folder.addJob();
    folder.typeFirst('Half a sen');
    askForJob('/shop', 'Quotes');
    const names = seen(folder);
    // At the first word of the page, before its list is read again.
    const arriving = folder.arrive();
    expect(folder.get()).toMatchObject({ adding: false, open: work().id });
    expect(work().name).toBe('Quotes');
    await arriving;
    expect(names).toEqual(['Quotes']);
    expect(work().rules?.rules).toHaveLength(1);
    expect(folder.get().first.text).toBe('Half a sen');
  });

  it('opens once the list is read, and the job used last is not opened on the way', async () => {
    preference.used = ['Bookings'];
    const { folder, work } = stage(FILES());
    askForJob('/shop', 'Quotes');
    const names = seen(folder);
    await folder.arrive();
    expect(work().name).toBe('Quotes');
    expect(names).toEqual(['Quotes']);
    expect(preference.used).toEqual(['Quotes', 'Bookings']);
  });

  it.each([
    ['held', 'asked for', true, 'NFC', 'NFD'],
    ['not held', 'on the disk', false, 'NFD', 'NFC'],
  ] as const)('is found in a list %s by a Korean name that is decomposed as %s', async (_, __, isHeld, listed, asked) => {
    const { folder, work } = stage({ Bookings: ['Answer'], ['재고 보고'.normalize(listed)]: ['Count'] });
    if (isHeld) await folder.arrive();
    askForJob('/shop', '재고 보고'.normalize(asked));
    await folder.arrive();
    expect(work().name.normalize('NFC')).toBe('재고 보고');
  });

  it('opens the page as ever when its file is gone, also if the file comes back later', async () => {
    const { folder, files, work } = stage(FILES());
    await folder.arrive();
    askForJob('/shop', 'Gone');
    await folder.arrive();
    expect(work().name).toBe('Bookings');
    files.Gone = ['Back'];
    await folder.reread();
    expect(work().name).toBe('Bookings');
  });

  it('is let go when another folder opens, and does not open twice', async () => {
    const { folder, work } = stage(FILES());
    askForJob('/bakery', 'Quotes');
    await folder.arrive();
    expect(work().name).toBe('Bookings');
    askForJob('/shop', 'Quotes');
    await folder.arrive();
    await folder.open(folder.get().works!.find(({ name }) => name === 'Bookings')!.id);
    await folder.arrive();
    expect(work().name).toBe('Bookings');
  });
});

describe('finding what is not known of a job that is there', () => {
  /** A job kept with its sentence alone, and the run that looks for what it leaves open. */
  async function finding() {
    const set = stage({ Quotes: ['Write quotes'] });
    await set.folder.arrive();
    const find = () => void set.folder.find(set.work().id);
    find();
    return { ...set, find, first: await set.turn(0) };
  }

  it('makes cases up inside the job, under its own name and from its own sentence', async () => {
    const set = stage({ Quotes: ['Write quotes'] });
    const said = vi.spyOn(set.calls, 'first');
    await set.folder.arrive();
    const { id } = set.work();
    void set.folder.find(id);
    void set.folder.find(id);
    const first = await set.turn(0);
    expect(set.work()).toMatchObject({ cases: [], run: { cases: [1, 2, 3, 4] } });
    first.say({ job: { ...JOB, name: 'Another name' }, questions: [question('Tax')], cases: [result(1, '[[Tax]]', ['Tax'])] });
    await waitFor(() => expect(set.work().cases).toHaveLength(1));
    first.end();
    await waitFor(() => expect(set.work().run).toBeNull());
    expect(said.mock.calls).toEqual([['/shop', 'Write quotes']]);
    expect(set.folder.get().works).toHaveLength(1);
    expect(set.work()).toMatchObject({ id, name: 'Quotes', jobPath: 'Quotes', madeUp: true, failed: false, opened: 1, asked: { about: 'Tax' }, fieldOpen: false });
  });

  it('goes back to the job as it was when stopped, and starts again', async () => {
    const { folder, work, first, find, turn } = await finding();
    folder.stop(work().id);
    expect(first.signal.aborted).toBe(true);
    expect(work()).toMatchObject({ run: null, failed: false, cases: [] });
    find();
    await turn(1);
    expect(work().run).not.toBeNull();
  });

  it('says that no answer came, and tries again', async () => {
    const { work, first, find, turn } = await finding();
    first.end('failed');
    await waitFor(() => expect(work()).toMatchObject({ run: null, failed: true, madeUp: true, noAnswer: { error: 'x' } }));
    find();
    await turn(1);
    expect(work()).toMatchObject({ failed: false });
  });

  it('says why the job is not given to an AI, beside the sentence that was asked about', async () => {
    const { work, first } = await finding();
    first.say({ job: { ...JOB, stop: { why: 'It picks people.', instead: null } } });
    await waitFor(() => expect(work()).toMatchObject({ run: null, failed: false, declined: { sentence: 'Write quotes', why: { kind: 'refused' } } }));
    expect(first.signal.aborted).toBe(true);
  });

  it('is over once a real text is handed over, and its field stays open while one is typed', async () => {
    const { folder, work, first, turn } = await finding();
    folder.update(work().id, (now) => ({ ...now, field: 'Half a request' }));
    first.say({ job: JOB, cases: [result(1, 'a')] });
    await waitFor(() => expect(work()).toMatchObject({ fieldOpen: true, field: 'Half a request' }));
    void folder.doField(work().id);
    await turn(1);
    expect(first.signal.aborted).toBe(true);
    expect(work()).toMatchObject({ madeUp: false, cases: [{ text: 'Half a request' }] });
  });

  it('ends when a text is refused, which is then said of the text', async () => {
    const { folder, work, calls, first } = await finding();
    calls.cases = () => Promise.resolve({ kind: 'failed', failure: new Error('x') as never });
    folder.update(work().id, (now) => ({ ...now, field: 'a' }));
    await folder.doField(work().id);
    expect(first.signal.aborted).toBe(true);
    expect(work()).toMatchObject({ run: null, failed: true, madeUp: false, field: 'a' });
  });
});

describe('an answer', () => {
  it('stands at once in every waiting blank, is kept with the sentence, and does those cases again', async () => {
    const { folder, work, turn, kept, first } = await begun();
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    await folder.keep(work().id, { kind: 'answer', words: 'It is included.', settled: { words: 'It is included.' }, typed: 'It is included.' }, OWNER);

    expect(kept).toEqual([{
      job: { kind: 'new', name: 'Quotes', sentence: 'Write quotes', answer: { about: 'Tax', question: 'Tax?', words: 'It is included.' }, work: null },
      decidedBy: 'Owner', typedBy: 'Owner',
    }]);
    expect(preference.signs).toBe('Owner');
    expect(work().rules?.rules).toHaveLength(2);
    expect(blankLook(work(), work().cases[0]!, 'tax')).toEqual({ kind: 'given', words: 'It is included.' });
    // The page stays on this letter, which asks nothing more; the other question is of the next one.
    expect(work()).toMatchObject({ opened: 1, asked: null });
    folder.update(work().id, (now) => withOpened(now, 2));
    expect(work().asked?.about).toBe('Price');
    const again = await turn(1);
    expect(numbersOf(again)).toEqual([1, 2]);
    // Each starts from what stands there, with every question still open.
    expect(againOf(again, 2)).toMatchObject({
      note: null,
      now: { text: '[[Price]] [[Tax]]', questions: [{ about: 'Price', question: 'Price?' }, { about: 'Tax', question: 'Tax?' }], rules: [1] },
    });

    // A half-typed answer stays, its question open, whatever arrives.
    folder.update(work().id, (now) => ({ ...now, drafts: { 'ask:price': '15,0' } }));
    again.say({ cases: [result(1, 'Included'), result(2, 'Free. Included')] });
    await waitFor(() => expect(work().cases[1]!.result?.text).toBe('Free. Included'));
    expect(work()).toMatchObject({ opened: 2, asked: { about: 'Price' } });
    expect(work().cases[0]!.was).toBe('[[Tax]]');
  });

  it('kept while a run goes costs it no case: what waits for the answer is done after it', async () => {
    const { folder, work, turn, turns } = await pasted(['a', 'b', 'c', 'd']);
    const first = await turn(0);
    first.say({ questions: [question('Tax'), question('Price')], cases: [result(1, '[[Tax]]', ['Tax']), result(2, 'b')] });
    await waitFor(() => expect(work().cases[1]!.result).not.toBeNull());
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    expect(first.signal.aborted).toBe(false);
    expect(isQueued(work(), work().cases[0]!)).toBe(true);
    expect(waitsForRedo(work(), work().cases[0]!)).toBe(false);
    // Four cases, however often one is done: the one that waits again is not done.
    expect(progressOf(work())).toEqual({ done: 1, of: 4 });
    // One that was on its way was made without the answer, so its turn comes too.
    first.say({ questions: [question('Tax')], cases: [result(3, '[[Tax]]', ['Tax']), result(4, 'd')] });
    await waitFor(() => expect(work().cases[3]!.result).not.toBeNull());
    first.end();
    const second = await turn(1);
    expect(numbersOf(second)).toEqual([1, 3]);
    second.say({ cases: [result(1, 'A'), result(3, 'C')] });
    second.end();
    await waitFor(() => expect(work()).toMatchObject({ run: null, left: [], failed: false }));
    expect(work().cases.map(({ result }) => result?.text)).toEqual(['A', 'b', 'C', 'd']);
    expect(turns).toHaveLength(2);
  });

  it('does the latest cases again after a rule no case asked for, and takes it back with its words', async () => {
    const { folder, work, turn } = await tried();
    const kept = await folder.keep(work().id, { kind: 'add', about: 'Added by hand', words: 'Delivery is $3' }, OWNER);
    expect(numbersOf(await turn(1))).toEqual([1, 2]);
    expect(kept).toMatchObject({ typed: { key: 'add', words: 'Delivery is $3' } });
  });

  it('counts each case of a run once, also through a redo on top of a redo, a stop and going on', async () => {
    const { folder, work, turn } = await tried();
    const progress = () => progressOf(work());
    const wrong = () => folder.keep(work().id, { kind: 'wrong', caseId: 1, about: 'Corrected', words: 'shorter' }, OWNER);
    expect(progress()).toBeNull();
    await wrong();
    const redo = await turn(1);
    expect(progress()).toEqual({ done: 0, of: 2 });
    redo.say({ rules: [1, 2], cases: [result(1, 'A')] });
    await waitFor(() => expect(progress()).toEqual({ done: 1, of: 2 }));
    await wrong();
    expect(progress()).toEqual({ done: 0, of: 2 });
    redo.say({ rules: [1, 2], cases: [result(2, 'B')] });
    redo.end();
    const second = await turn(2);
    expect(numbersOf(second)).toEqual([1, 2]);
    expect(progress()).toEqual({ done: 0, of: 2 });
    second.say({ rules: [1, 2, 3], cases: [result(1, 'AA')] });
    await waitFor(() => expect(progress()).toEqual({ done: 1, of: 2 }));
    folder.stop(work().id);
    expect(progress()).toBeNull();
    void folder.goOn(work().id);
    await turn(3);
    expect(progress()).toEqual({ done: 1, of: 2 });
  });

  it('waits for its redo when the run is stopped first, and one press does that case alone', async () => {
    const { folder, work, turn } = await pasted(['a', 'b', 'c']);
    (await turn(0)).say({ questions: [question('Tax')], cases: [result(1, '[[Tax]]', ['Tax']), result(2, '[[Tax]]', ['Tax'])] });
    await waitFor(() => expect(work().cases[1]!.result).not.toBeNull());
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    folder.stop(work().id);
    expect(work()).toMatchObject({ run: null, left: [1, 2, 3], failed: false });
    void folder.redoWaiting(work().id, 1);
    const alone = await turn(1);
    expect(numbersOf(alone)).toEqual([1]);
    alone.say({ cases: [result(1, 'A')] });
    alone.end();
    await waitFor(() => expect(work()).toMatchObject({ run: null, left: [2, 3], failed: false }));
  });

  it('keeps the earlier result, and its redo to press, when the new line is not taken', async () => {
    const { folder, work, turn } = await pasted(['a']);
    const first = await turn(0);
    first.say({ questions: [question('Tax')], cases: [result(1, '[[Tax]]', ['Tax'])] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    const again = await turn(1);
    again.say({ refusedLines: [{ case: 1, reason: 'blank' }] });
    again.end();
    await waitFor(() => expect(work()).toMatchObject({ run: null, failed: false, cases: [{ held: null, result: { text: '[[Tax]]' } }] }));
    expect(waitsForRedo(work(), work().cases[0]!)).toBe(true);
  });

  it('stays in the blank when the rewrite fails, and the rest is offered', async () => {
    const { folder, work, turn } = await tried();
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    (await turn(1)).end('failed');
    await waitFor(() => expect(work()).toMatchObject({ run: null, failed: true, left: [1, 2], noAnswer: { error: 'x' } }));
    expect(blankLook(work(), work().cases[0]!, 'tax')).toEqual({ kind: 'given', words: 'yes' });
    void folder.goOn(work().id);
    expect(numbersOf(await turn(2))).toEqual([1, 2]);
  });

  it('is no part of what is copied until the case is done again, and a stopped one says so', async () => {
    const { folder, work, turn } = await tried();
    await folder.keep(work().id, { kind: 'answer', words: 'three orders or more', settled: { words: 'three orders or more' }, typed: '' }, OWNER);
    await turn(1);
    expect(blankLook(work(), work().cases[0]!, 'tax')).toEqual({ kind: 'given', words: 'three orders or more' });
    expect(copied(work(), 0)).toBe('[Tax]');
    expect(waitsForRedo(work(), work().cases[0]!)).toBe(false);
    folder.stop(work().id);
    expect(copied(work(), 0)).toBe('[Tax]');
    expect(waitsForRedo(work(), work().cases[0]!)).toBe(true);
    void folder.redoWaiting(work().id, 1);
    (await turn(2)).say({ cases: [result(1, 'Included for you')] });
    await waitFor(() => expect(copied(work(), 0)).toBe('Included for you'));
  });

  it('is not asked for again, and neither is a blank that differs each time', async () => {
    const { folder, work, turn } = await tried();
    await folder.keep(work().id, { kind: 'answer', words: 'It differs.', settled: 'differs', typed: '' }, OWNER);
    expect(blankLook(work(), work().cases[0]!, 'tax')).toEqual({ kind: 'fill', words: null });
    (await turn(1)).say({ questions: [question('tax')], cases: [result(1, '[[tax]]', ['tax'])] });
    await waitFor(() => expect(work().cases[0]!.redoing).toBe(false));
    expect(openQuestions(work()).map(({ about }) => about)).toEqual(['Price']);
  });

  it('is asked for again when two rules disagree', async () => {
    const { folder, work, turn } = await tried();
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    (await turn(1)).say({ questions: [question('Tax', [1, 2])], cases: [result(1, '[[Tax]]', ['Tax'])] });
    await waitFor(() => expect(openQuestions(work()).some(({ disagree }) => disagree.length === 2)).toBe(true));
  });

  it('taken back leaves the job with nothing kept, its question open and every result as it stood', async () => {
    const { folder, work, turn, turns, files, first } = await begun();
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const stood = work().cases.map(({ result }) => result);
    const write = await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, { decidedBy: 'Owner', typedBy: 'Clerk' });
    const again = await turn(1);
    again.say({ cases: [result(1, 'Included')], rules: [1, 2] });
    await waitFor(() => expect(work().cases[0]!.result?.text).toBe('Included'));
    expect(work()).toMatchObject({ drafts: {}, deciders: {} });
    await folder.undo(write!);
    expect(work()).toMatchObject({ drafts: { 'ask:tax': 'yes' }, deciders: { 'ask:tax': 'Owner' } });
    expect(again.signal.aborted).toBe(true);
    expect(work().cases.map(({ result }) => result)).toEqual(stood);
    expect(work()).toMatchObject({ run: null, left: [], failed: false, settled: {} });
    expect(turns).toHaveLength(2);
    expect(files).toEqual({});
    expect(work()).toMatchObject({ jobPath: null, rules: null, sentence: 'Write quotes' });
    expect(openQuestions(work()).map(({ about }) => about)).toContain('Tax');
  });

  it.each([['', 'Tax'], ['By noon', 'When']])('taken back is asked again, unless the next one is being answered: "%s"', async (typed, asked) => {
    const { folder, work, turn } = await pasted(['a']);
    const first = await turn(0);
    first.say({ questions: [question('Tax'), question('When')], cases: [result(1, '[[Tax]] [[When]]', ['Tax', 'When'])] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(work().asked?.about).toBe('Tax');
    const write = await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    const again = await turn(1);
    again.say({ rules: [1, 2], questions: [question('When')], cases: [result(1, 'yes [[When]]', ['When'])] });
    again.end();
    await waitFor(() => expect(work().asked?.about).toBe('When'));
    folder.update(work().id, (now) => ({ ...now, drafts: { ...now.drafts, 'ask:when': typed } }));
    await folder.undo(write!);
    expect(work().asked?.about).toBe(asked);
    expect(work().drafts['ask:tax']).toBe('yes');
  });

  it('taken back while a run goes loses no result that came since, and the run goes on with the rest', async () => {
    const { folder, work, turn } = await pasted(['a', 'b', 'c', 'd']);
    const first = await turn(0);
    first.say({ questions: [question('Tax')], cases: [result(1, '[[Tax]]', ['Tax'])] });
    await waitFor(() => expect(work().cases[0]!.result).not.toBeNull());
    const write = await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    first.say({ cases: [result(2, 'b')] });
    await waitFor(() => expect(work().cases[1]!.result).not.toBeNull());
    await folder.undo(write!);
    expect(work().cases.map(({ result }) => result?.text)).toEqual(['[[Tax]]', 'b', undefined, undefined]);
    expect(numbersOf(await turn(1))).toEqual([3, 4]);
  });

  it('taken back does again only a case put in since', async () => {
    const { folder, work, turn, first } = await begun();
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const write = await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    folder.update(work().id, (now) => ({ ...now, field: 'pasted' }));
    void folder.doField(work().id);
    await turn(2);
    await folder.undo(write!);
    expect(work().cases.map(({ text }) => text)).toEqual(['pasted']);
    expect(numbersOf(await turn(3))).toEqual([3]);
  });

  it('to a job nothing is kept of writes its sentence anew, which every result was not made under', async () => {
    const { folder, work, turn } = await tried();
    const rule = { number: 1, about: 'Quotes', question: null, words: 'Write quotes', decidedBy: '', typedBy: '', day: '', isJobSentence: true, replaces: null };
    await folder.keep(work().id, { kind: 'correct', rule, words: 'Write short quotes', settled: { words: '' }, typed: 'Write short quotes' }, OWNER);
    expect(againOf(await turn(1), 1)?.now?.rules).toEqual([]);
  });
});

describe('an answer that does not settle its question', () => {
  /** Its rule was sent, and the blank stands still. */
  async function unsettled() {
    const set = await pasted(['a', 'b']);
    const { calls } = set;
    // The file as Rust reads it: a correction keeps what its rule is about.
    const entries: JobRules['rules'] = [{ number: 1, about: 'Quotes', question: null, words: 'Write quotes', decidedBy: 'O', typedBy: 'O', day: '2026-12-24', isJobSentence: true, replaces: null }];
    let taken: JobRules['rules'] = [];
    calls.job = (_, jobPath) => ok({ jobPath, name: 'Quotes', notRead: [], rules: [...entries] });
    calls.keep = async (_, { job, decidedBy, typedBy }) => {
      set.kept.push({ job, decidedBy, typedBy });
      const at = job.kind === 'correction' ? entries.findIndex(({ number }) => number === job.replaces) : -1;
      const said = job.kind === 'correction' ? { ...entries[at]!, words: job.words } : job.answer!;
      const number = Math.max(...entries.map((entry) => entry.number)) + 1;
      taken = [...entries];
      if (at >= 0) entries.splice(at, 1);
      entries.push({ ...said, number, decidedBy, typedBy, day: '2026-12-24', isJobSentence: false, replaces: job.kind === 'correction' ? job.replaces : null });
      return { jobPath: 'Quotes', name: 'Quotes', number, receipt: RECEIPT };
    };
    calls.undo = async () => { entries.splice(0, entries.length, ...taken); };
    const first = await set.turn(0);
    first.say({ questions: [question('Wrapping')], cases: [result(1, '[[Wrapping]]', ['Wrapping']), result(2, 'b')] });
    first.end();
    await waitFor(() => expect(set.work().run).toBeNull());
    const keep = (words: string, settled: Settled = { words }, by = OWNER) => set.folder.keep(set.work().id, { kind: 'answer', words, settled, typed: words }, by);
    await keep('Delivery is 4,000.');
    expect(openQuestions(set.work())).toEqual([]);
    const again = await set.turn(1);
    again.say({ rules: [1, 2], cases: [result(1, 'x [[Wrapping]]', ['Wrapping'])] });
    again.end();
    await waitFor(() => expect(set.work().run).toBeNull());
    return { ...set, keep, failed: () => unsettledBy(set.work(), set.work().cases[0]!, 'wrapping') };
  }

  it('is asked for as before once the next answer is taken back, with nothing waiting', async () => {
    const { folder, work, turn, keep } = await unsettled();
    const next = await keep('Wrapping is 2,000.');
    await turn(2);
    await folder.undo(next!);
    expect(openQuestions(work())).toMatchObject([{ about: 'Wrapping' }]);
    expect(work()).toMatchObject({ run: null, left: [] });
  });

  it('is asked for again in the same words, and the next answer takes its place', async () => {
    const { work, turn, kept, keep, failed } = await unsettled();
    expect(work()).toMatchObject({ opened: 1, asked: { about: 'Wrapping', question: 'Wrapping?' } });
    expect(openQuestions(work())).toHaveLength(1);
    expect(blankLook(work(), work().cases[0]!, 'wrapping')).toEqual({ kind: 'asked' });
    expect(failed()).toMatchObject({ number: 2, words: 'Delivery is 4,000.' });
    await keep('Wrapping is 2,000.');
    expect(kept.at(-1)!.job).toEqual({ kind: 'correction', jobPath: 'Quotes', replaces: 2, replacedWords: 'Delivery is 4,000.', words: 'Wrapping is 2,000.' });
    // Until the case is done with it, the new answer stands there and nothing is asked.
    expect(blankLook(work(), work().cases[0]!, 'wrapping')).toEqual({ kind: 'given', words: 'Wrapping is 2,000.' });
    expect(openQuestions(work())).toEqual([]);
    expect(numbersOf(await turn(2))).toEqual([1]);
  });

  it('is asked for in a later case too, which wrote no question', async () => {
    const { work, turn, paste, failed } = await unsettled();
    paste(['c']);
    const third = await turn(2);
    third.say({ rules: [1, 2], cases: [result(3, '[[Wrapping]]', ['Wrapping'])] });
    third.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(work()).toMatchObject({ opened: 3, asked: { about: 'Wrapping' } });
    expect(failed()).not.toBeNull();
  });

  it('becomes a rule that says it differs each time, which is asked about no more', async () => {
    const { work, turn, keep } = await unsettled();
    await keep('It differs.', 'differs');
    const third = await turn(2);
    third.say({ rules: [1, 3], cases: [result(1, 'x [[Wrapping]]', [], ['Wrapping'])] });
    third.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(openQuestions(work())).toEqual([]);
    expect(blankLook(work(), work().cases[0]!, 'wrapping')).toEqual({ kind: 'fill', words: null });
  });

  it('ends when the words themselves say that it differs, and asks anew once they say something else', async () => {
    const { work, turn, keep, folder } = await unsettled();
    await keep('We decide it for each order.');
    const third = await turn(2);
    third.say({ rules: [1, 3], cases: [result(1, 'x [[Wrapping]]', [], ['Wrapping'])] });
    third.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(openQuestions(work())).toEqual([]);
    expect(blankLook(work(), work().cases[0]!, 'wrapping')).toEqual({ kind: 'fill', words: null });

    const rule = work().rules!.rules.at(-1)!;
    const words = '3,000 except far away';
    await folder.keep(work().id, { kind: 'correct', rule, words, settled: { words }, typed: words }, OWNER);
    void folder.redoOne(work().id, 1, null);
    const fourth = await turn(3);
    fourth.say({ rules: [1, 4], cases: [result(1, 'x [[Wrapping]]', ['Wrapping'])] });
    fourth.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(openQuestions(work())).toMatchObject([{ about: 'Wrapping' }]);
  });

  it('ends when the agent reads the same words again as something that differs', async () => {
    const { folder, work, turn } = await unsettled();
    void folder.redoOne(work().id, 1, null);
    const third = await turn(2);
    third.say({ rules: [1, 2], cases: [result(1, 'x [[Wrapping]]', [], ['Wrapping'])] });
    third.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(openQuestions(work())).toEqual([]);
  });

  it('is still unsettled under another name in the same words, with nothing done again', async () => {
    const { folder, work, turns, keep, failed } = await unsettled();
    const write = await keep('Delivery is 4,000.', undefined, { ...OWNER, decidedBy: 'Someone' });
    expect(turns).toHaveLength(2);
    expect(failed()).toMatchObject({ number: 3, decidedBy: 'Someone' });
    expect(openQuestions(work())).toHaveLength(1);
    await folder.undo(write!);
    expect(failed()).toMatchObject({ number: 2 });
  });

  it('stands again, with its question, when the next answer is taken back', async () => {
    const { folder, work, keep, failed } = await unsettled();
    const write = await keep('Wrapping is 2,000.');
    await folder.undo(write!);
    expect(failed()).toMatchObject({ number: 2, words: 'Delivery is 4,000.' });
    expect(work()).toMatchObject({ run: null, asked: { about: 'Wrapping' }, drafts: { 'ask:wrapping': 'Wrapping is 2,000.' } });
  });
});

it('tells every request which blanks it asked about, answered or not, each under its first name', async () => {
  const { folder, work, turn, told, paste } = await pasted(['a', 'b']);
  const first = await turn(0);
  expect(told.flat()).toEqual([]);
  first.say({ questions: [question('Tax'), question('Late fee')], cases: [result(1, '[[Tax]]', ['Tax']), result(2, '[[Late fee]]', ['Late fee'])] });
  first.end();
  await waitFor(() => expect(work().run).toBeNull());
  const both = [question('Tax'), question('Late fee')].map(({ about, question: words }) => ({ about, question: words }));
  await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
  const again = await turn(1);
  expect(told.at(-1)).toEqual(both);
  again.say({ cases: [result(1, 'a')] });
  again.end();
  await waitFor(() => expect(work().run).toBeNull());
  paste(['c']);
  const second = await turn(2);
  expect(told.at(-1)).toEqual(both);
  // The same blank written another way is no third one.
  second.say({ questions: [question('late_fee')], cases: [result(3, '[[late_fee]]', ['late_fee'])] });
  second.end();
  await waitFor(() => expect(work().run).toBeNull());
  expect(work().named).toEqual(both);
});

describe('the open case', () => {
  it('and its question stay where they are, whatever arrives or ends elsewhere', async () => {
    const { folder, work, turn } = await pasted(['a', 'b', 'c']);
    // Open while it is still being written.
    expect(work()).toMatchObject({ opened: 1, asked: null });
    const first = await turn(0);
    first.say({ questions: [question('Tax'), question('Price')], cases: [result(2, '[[Price]]', ['Price'])] });
    await waitFor(() => expect(work().cases[1]!.result).not.toBeNull());
    expect(work()).toMatchObject({ opened: 1, asked: null });
    first.say({ questions: [question('Tax'), question('Price')], cases: [result(1, '[[Tax]] [[Price]]', ['Tax', 'Price'])] });
    await waitFor(() => expect(work().asked?.about).toBe('Price'));
    folder.update(work().id, (now) => withOpened(now, 1, work().cases[0]!.result!.questions[0]!));
    expect(work().asked?.about).toBe('Tax');
    // Another question is now the one of most cases; the one that is asked stays.
    first.say({ questions: [question('Price')], cases: [result(3, '[[Price]]', ['Price'])] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(work()).toMatchObject({ opened: 1, asked: { about: 'Tax' } });
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    expect(work()).toMatchObject({ opened: 1, asked: { about: 'Price' } });
  });

  it('is the first of a new press, and one of an earlier press asks its own question', async () => {
    const { folder, work, turn, paste } = await pasted(['a', 'b']);
    const first = await turn(0);
    first.say({ questions: [question('Tax')], cases: [result(1, 'a'), result(2, '[[Tax]]', ['Tax'])] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    folder.update(work().id, (now) => withOpened(now, 2));
    paste(['c']);
    await turn(1);
    expect(work()).toMatchObject({ opened: 3, asked: null });
    folder.update(work().id, (now) => withOpened(now, 2));
    expect(work().asked?.about).toBe('Tax');
    await folder.arrive();
    expect(work().opened).toBe(2);
  });

  it('keeps half-typed words with their question, in whichever case it is read', async () => {
    const { folder, work } = await tried();
    folder.update(work().id, (now) => ({ ...now, drafts: { 'ask:tax': 'incl' } }));
    folder.update(work().id, (now) => withOpened(now, 2, work().cases[1]!.result!.questions[0]!));
    expect(work()).toMatchObject({ asked: { about: 'Price' }, drafts: { 'ask:tax': 'incl' } });
    folder.update(work().id, (now) => withOpened(now, 1));
    expect(work()).toMatchObject({ asked: { about: 'Tax' }, drafts: { 'ask:tax': 'incl' } });
  });
});

describe('how a case stands', () => {
  const kinds = (work: JobWork) => work.cases.map((one) => caseState(work, one).kind);

  it('is said in one word: the first the agent has is being written, the others wait', async () => {
    const { folder, calls, work, turn } = await pasted(['a', 'b', 'c', 'd', 'e', 'f']);
    const first = await turn(0);
    expect(kinds(work())).toEqual(['writing', ...Array.from({ length: 5 }, () => 'waiting')]);
    calls.now = () => 7000;
    first.say({
      questions: [question('Tax'), question('Price')],
      cases: [result(1, '[[Tax]] [[Price]]', ['Tax', 'Price']), { ...result(2, 'b [[Name]]', [], ['Name']), doubt: 'No rule says so.' }, result(3, '[[Name]]', [], ['Name']), result(4, 'd')],
      refusedLines: [{ case: 5, reason: 'blank' }],
    });
    await waitFor(() => expect(work().cases[3]!.result).not.toBeNull());
    expect(kinds(work())).toEqual(['asks', 'doubt', 'fill', 'done', 'held', 'writing']);
    expect(caseState(work(), work().cases[0]!)).toEqual({ kind: 'asks', count: 2 });
    // The seconds are of this case, not of the run.
    expect(caseState(work(), work().cases[5]!)).toEqual({ kind: 'writing', since: 7000, again: false });
    folder.stop(work().id);
    expect(kinds(work()).at(-1)).toBe('left');
  });

  it('is copied while its text is the one that was copied, and the next to copy is the nearest below', async () => {
    const { folder, work, turn } = await pasted(['a', 'b', 'c']);
    const first = await turn(0);
    first.say({ cases: [result(1, 'a'), { ...result(2, 'b [[Name]]', [], ['Name']), doubt: 'No rule says so.' }, result(3, 'c')] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const copy = (id: number) => folder.update(work().id, (now) => withCopied(now, id, textToCopy(now, now.cases[id - 1]!)!));
    const next = () => nextCase(work())?.id ?? null;
    folder.update(work().id, (now) => withOpened(now, 2));
    copy(2);
    expect(kinds(work())).toEqual(['done', 'copied', 'done']);
    expect(next()).toBe(3);
    folder.update(work().id, (now) => withOpened(now, 3));
    copy(3);
    expect(next()).toBe(1);
    copy(1);
    expect(next()).toBeNull();
    folder.update(work().id, (now) => withFilled(now, 2, 'name', 'Kim'));
    expect(kinds(work())).toEqual(['copied', 'doubt', 'copied']);
    void folder.redoOne(work().id, 1, 'shorter');
    (await turn(1)).say({ cases: [result(1, 'A')] });
    await waitFor(() => expect(kinds(work())[0]).toBe('done'));
  });

  it('waits for its press after a redo whose line was not taken, while the run goes on', async () => {
    const { folder, work, turn } = await tried();
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    (await turn(1)).say({ refusedLines: [{ case: 1, reason: 'blank' }] });
    await waitFor(() => expect(kinds(work())).toEqual(['left', 'writing']));
  });
});

describe('a job nothing is kept of', () => {
  it('is kept in the new words when its sentence is corrected, and an Undo brings the old ones back', async () => {
    const { folder, work, kept, files } = await begun();
    const rule = { number: 1, about: 'Quotes', question: null, words: 'Write quotes', decidedBy: '', typedBy: '', day: '', isJobSentence: true, replaces: null };
    const write = await folder.keep(work().id, { kind: 'correct', rule, words: 'Write short quotes', settled: { words: '' }, typed: 'Write short quotes' }, OWNER);
    expect(kept).toEqual([{ job: { kind: 'new', name: 'Quotes', sentence: 'Write short quotes', answer: null, work: null }, decidedBy: 'Owner', typedBy: 'Owner' }]);
    expect(Object.keys(files)).toEqual(['Quotes']);
    expect(work()).toMatchObject({ jobPath: 'Quotes', sentence: 'Write short quotes' });
    await folder.undo(write!);
    expect(work()).toMatchObject({ jobPath: null, sentence: 'Write quotes', drafts: { 'correct:1': 'Write short quotes' } });
  });

  it('has a name of its own from its beginning', async () => {
    const { folder, turn, work } = stage({ Quotes: ['Write quotes'] });
    await folder.arrive();
    folder.addJob();
    folder.typeFirst('Write quotes');
    void folder.begin();
    const first = await turn(0);
    first.say({ job: JOB, cases: [result(1, 'x')] });
    await waitFor(() => expect(work().name).toBe('Quotes 2'));
    expect(progressOf(work())).toEqual({ done: 1, of: 4 });
  });
});

describe('a job whose file went or broke', () => {
  /** A job with a result, a half-typed answer and the pasted text of the next case. */
  async function atWork() {
    const files: Record<string, string[]> = { quotes: ['Write quotes', 'Tax is included'], other: ['x'] };
    const set = stage(files);
    await set.folder.arrive();
    await set.folder.open(set.folder.get().works!.find(({ name }) => name === 'quotes')!.id);
    const { id } = set.work();
    set.folder.update(id, (now) => ({ ...now, field: 'case' }));
    void set.folder.doField(id);
    const turn = await set.turn(0);
    turn.say({ questions: [question('When')], cases: [result(1, '[[When]]', ['When'])] });
    turn.end();
    await waitFor(() => expect(set.work().run).toBeNull());
    set.folder.update(id, (now) => ({ ...now, field: 'next', drafts: { 'ask:when': 'tomor' } }));
    await set.folder.open(set.folder.get().works!.find(({ name }) => name === 'other')!.id);
    return { ...set, id, one: () => set.folder.work(id) };
  }
  const HELD = { field: 'next', drafts: { 'ask:when': 'tomor' }, cases: [{ result: { text: '[[When]]' } }] };

  it('keeps its results and every typed word', async () => {
    const { folder, calls, files, one } = await atWork();
    delete files.quotes;
    await folder.reread();
    expect(one()).toMatchObject({ file: 'gone', ...HELD });
    calls.jobs = () => ok({ jobs: [], notRead: [{ jobPath: 'quotes', reason: 'no-title' }] });
    await folder.reread();
    expect(one()).toMatchObject({ file: 'unreadable', problem: 'no-title', ...HELD });
  });

  it('keeps the typed words when the file changed under a keep, and takes them on the next press', async () => {
    const { folder, calls, files, id, one } = await atWork();
    const { keep } = calls;
    calls.keep = () => Promise.reject('organization-file-changed: organization/rules/quotes.md');
    const press = () => folder.keep(id, { kind: 'answer', words: 'tomor', settled: { words: 'tomor' }, typed: 'tomor' }, OWNER);
    const before = one();
    await expect(press()).rejects.toMatch('organization-file-changed');
    expect(one()).toEqual(before);
    expect(one()).toMatchObject({ asked: { about: 'When' }, ...HELD });
    calls.keep = keep;
    await press();
    expect(files.quotes.at(-1)).toBe('tomor');
    expect(one()!.drafts).toEqual({});
  });

  it('is written again whole, each rule by its own people and day, before an answer is kept', async () => {
    const { folder, calls, files, kept, id, one } = await atWork();
    const days: Array<string | undefined> = [];
    const { keep } = calls;
    calls.keep = (root, answer, day) => {
      days.push(day);
      return keep(root, answer, day);
    };
    delete files.quotes;
    await folder.reread();
    await folder.keep(id, { kind: 'answer', words: 'tomorrow', settled: { words: 'tomorrow' }, typed: 'tomorrow' }, { ...OWNER, decidedBy: 'Someone' });
    expect(kept.map(({ job, decidedBy }) => [job.kind, decidedBy])).toEqual([['new', 'O'], ['kept', 'O'], ['kept', 'Someone']]);
    expect(days).toEqual(['2026-12-24', '2026-12-24', undefined]);
    expect(files.quotes).toEqual(['Write quotes', 'Tax is included', 'tomorrow']);
    expect(one()).toMatchObject({ file: 'there', rules: { rules: [{}, {}, {}] } });
  });

  it('takes a correction of a rule whose line was written by hand', async () => {
    const { folder, calls, files, kept, id, one } = await atWork();
    const { keep } = calls;
    // The file is written with every line trimmed, as the native side does.
    calls.keep = (root, answer, day) => keep(root, answer.job.kind === 'kept' ? { ...answer, job: { ...answer.job, answer: { ...answer.job.answer, words: answer.job.answer.words.trim() } } } : answer, day);
    files.quotes[1] = 'Tax is included  ';
    await folder.open(id);
    const rule = one()!.rules!.rules.find(({ words }) => words === 'Tax is included  ')!;
    await folder.open(folder.get().works!.find(({ name }) => name === 'other')!.id);
    delete files.quotes;
    await folder.reread();
    await folder.keep(id, { kind: 'correct', rule, words: 'Tax is extra', settled: { words: 'Tax is extra' }, typed: 'Tax is extra' }, OWNER);
    expect(kept.at(-1)!.job).toMatchObject({ kind: 'correction', replacedWords: 'Tax is included', words: 'Tax is extra' });
  });

  it('leaves no half of itself when it cannot be written again', async () => {
    const { folder, calls, files, id, one } = await atWork();
    const { keep, undo } = calls;
    const taken: string[] = [];
    calls.keep = (root, answer, day) => (answer.job.kind === 'new' ? keep(root, answer, day) : Promise.reject(new Error('full')));
    calls.undo = async (root, receipt) => {
      taken.push('undone');
      delete files.quotes;
      void undo;
      void root;
      void receipt;
    };
    delete files.quotes;
    await folder.reread();
    await expect(folder.writeAgain(id)).rejects.toThrow('full');
    expect(taken).toHaveLength(1);
    expect(one()).toMatchObject({ file: 'gone', ...HELD });
  });
});

describe('a job in use', () => {
  it('takes a text with blank lines as one case, or cuts it when the person said so, and remembers that', async () => {
    const { folder, work, turn } = stage(FILES());
    await folder.arrive();
    const run = async (at: number) => {
      folder.update(work().id, (now) => ({ ...now, field: 'a\n\nb' }));
      void folder.doField(work().id);
      const { ask, end } = await turn(at);
      end();
      await waitFor(() => expect(work().run).toBeNull());
      return ask.kind === 'again' ? ask.cases.map(({ text }) => text) : [];
    };
    expect(await run(0)).toEqual(['a\n\nb']);
    folder.setSplit(work().id, true);
    expect(await run(1)).toEqual(['a', 'b']);
    expect(preference.split).toEqual([work().jobPath]);
  });

  it('does nothing again when only the name of a rule is corrected', async () => {
    const { folder, work, turn, turns, kept } = stage(FILES());
    await folder.arrive();
    folder.update(work().id, (now) => ({ ...now, field: 'a' }));
    void folder.doField(work().id);
    const first = await turn(0);
    first.say({ cases: [result(1, 'a')] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const rule = work().rules!.rules[0]!;
    await folder.keep(work().id, { kind: 'correct', rule, words: rule.words, settled: { words: rule.words }, typed: rule.words }, { ...OWNER, decidedBy: 'Someone' });
    expect(kept).toMatchObject([{ job: { kind: 'correction', replaces: 1 }, decidedBy: 'Someone' }]);
    expect(work()).toMatchObject({ run: null, cases: [{ result: { text: 'a' }, redoing: false }] });
    expect(turns).toHaveLength(1);
  });

  const FILES = () => ({ Quotes: ['Write quotes'], Mail: ['Answer mail'] });

  it.each([
    ['is overtaken by a later one', false],
    ['fails', true],
  ])('opens the last one used when the first list %s', async (_, fails) => {
    const { folder, calls, work } = stage(FILES());
    preference.used = ['Mail'];
    const { jobs } = calls;
    let release = () => {};
    calls.jobs = async (root) => {
      calls.jobs = jobs;
      await new Promise<void>((resolve) => { release = resolve; });
      return fails ? { kind: 'failed', failure: { code: 'starting' } as never } : jobs(root);
    };
    const arriving = folder.arrive();
    if (!fails) await folder.reread();
    release();
    await arriving;
    if (fails) await folder.reread();
    expect(work().name).toBe('Mail');
    expect(folder.get().works?.map(({ name }) => name)).toEqual(['Mail', 'Quotes']);
  });

  it.each(['keep', 'writeAgain'] as const)('stays one job when a list is read while its file is new: %s', async (how) => {
    const { folder, calls, work, files } = await tried();
    if (how === 'writeAgain') {
      await folder.keep(work().id, { kind: 'sentence' }, OWNER);
      delete files.Quotes;
      // It stood under another file name than the one it is written to again.
      folder.update(work().id, (now) => ({ ...now, jobPath: 'Old quotes', file: 'gone' }));
    }
    const { id } = work();
    const { job, keep } = calls;
    let lists = 0;
    // Once before the page knows the path and once after, as a slow disk has it.
    const listed = async <Value>(of: Promise<Value>) => { const value = await of; if (lists < 2) { lists += 1; await folder.reread(); } return value; };
    calls.keep = (...said) => listed(keep(...said));
    calls.job = (...at) => listed(job(...at));
    if (how === 'keep') await folder.keep(id, { kind: 'sentence' }, OWNER);
    else await folder.writeAgain(id);
    await folder.reread();
    expect(folder.get()).toMatchObject({ open: id, works: [{ id, jobPath: 'Quotes', file: 'there' }] });
    expect(folder.get().works).toHaveLength(1);
  });

  it('opens the last one used, and every job keeps its place', async () => {
    preference.used = ['Quotes'];
    const { folder, work } = stage(FILES());
    await folder.arrive();
    const names = () => folder.get().works?.map(({ name }) => name);
    expect(work().name).toBe('Quotes');
    expect(names()).toEqual(['Mail', 'Quotes']);
    await folder.open(folder.get().works![0]!.id);
    await folder.arrive();
    await folder.open(folder.get().works![1]!.id);
    await folder.arrive();
    expect(names()).toEqual(['Mail', 'Quotes']);
  });

  it('does thirty pasted cases in two requests and offers what a stop left', async () => {
    const { folder, work, turn } = stage(FILES());
    await folder.arrive();
    folder.setSplit(work().id, true);
    folder.update(work().id, (now) => ({ ...now, field: Array.from({ length: 30 }, (_, at) => `c${at}`).join('\n\n') }));
    void folder.doField(work().id);
    const first = await turn(0);
    expect(numbersOf(first)).toHaveLength(24);
    // Every row stands at once, and only what the agent has is being done.
    expect(latestCases(work()).filter((one) => one.redoing)).toHaveLength(24);
    expect(latestCases(work()).filter((one) => isQueued(work(), one))).toHaveLength(6);
    expect(progressOf(work())).toEqual({ done: 0, of: 30 });
    first.say({ cases: numbersOf(first).map((number) => result(number, 'x')) });
    first.end();
    const second = await turn(1);
    expect(numbersOf(second)).toEqual([25, 26, 27, 28, 29, 30]);
    second.say({ cases: [result(25, 'x')], refusedLines: [{ case: 26, reason: 'rule-not-given' }] });
    await waitFor(() => expect(work().cases.filter((one) => one.result ?? one.held)).toHaveLength(26));
    folder.stop(work().id);
    expect(work()).toMatchObject({ field: '', run: null, failed: false, madeUp: false, left: [26, 27, 28, 29, 30] });
  });

  it('sends what was asked of one case again after its run failed, until a result came', async () => {
    const { folder, work, turn } = await pasted(['a', 'b']);
    const first = await turn(0);
    first.say({ cases: [result(1, 'a'), result(2, 'b')] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    void folder.redoOne(work().id, 2, 'shorter');
    (await turn(1)).end('failed');
    await waitFor(() => expect(work()).toMatchObject({ run: null, failed: true, left: [2] }));
    void folder.goOn(work().id);
    const again = await turn(2);
    expect(againOf(again, 2)).toMatchObject({ note: 'shorter' });
    // Asked for something else while that one is on its way: its result answers the first note alone.
    void folder.redoOne(work().id, 2, 'longer');
    again.say({ cases: [result(2, 'c')] });
    again.end();
    const last = await turn(3);
    expect(againOf(last, 2)).toMatchObject({ note: 'longer', now: { text: 'c' } });
    last.say({ cases: [result(2, 'd')] });
    last.end();
    await waitFor(() => expect(work().run).toBeNull());
    void folder.redoWaiting(work().id, 2);
    expect(againOf(await turn(4), 2)).toMatchObject({ note: null, now: { text: 'd' } });
  });

  it('leaves what was asked of one case to be done when an answer is taken back meanwhile', async () => {
    const { folder, work, turn } = await pasted(['a', 'b']);
    const first = await turn(0);
    first.say({ questions: [question('Tax')], cases: [result(1, '[[Tax]]', ['Tax']), result(2, 'b')] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const kept = await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    void folder.redoOne(work().id, 2, 'shorter');
    await folder.undo(kept!);
    expect(work()).toMatchObject({ run: null, left: [2] });
    void folder.goOn(work().id);
    expect(againOf(await turn(2), 2)).toMatchObject({ note: 'shorter' });
  });

  it('keeps a correction about its case, and one try of a single case keeps nothing', async () => {
    const { folder, work, turn, kept } = stage(FILES());
    await folder.arrive();
    folder.setSplit(work().id, true);
    folder.update(work().id, (now) => ({ ...now, field: 'hello [[x]] there\n\nsecond' }));
    void folder.doField(work().id);
    const first = await turn(0);
    first.say({ cases: [result(1, 'a'), result(2, 'b')] });
    first.end();
    await waitFor(() => expect(nothingLeftToAsk(work())).toBe(true));
    void folder.redoOne(work().id, 2, 'shorter');
    const single = await turn(1);
    expect(single.ask).toEqual({ kind: 'again', cases: [{ number: 2, text: 'second', note: 'shorter', now: { text: 'b', questions: [], rules: [1] } }] });
    single.end();
    await waitFor(() => expect(work().run).toBeNull());
    void folder.redoOne(work().id, 2, ' ');
    const anew = await turn(2);
    expect(againOf(anew, 2)).toEqual({ number: 2, text: 'second', note: null, now: null });
    anew.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(kept).toEqual([]);
    await folder.keep(work().id, { kind: 'wrong', caseId: 1, about: 'Corrected after a result', words: 'no greeting' }, OWNER);
    expect(kept[0]!.job).toMatchObject({ kind: 'kept', answer: { about: 'Corrected after a result', question: null, words: 'no greeting' } });
    expect(numbersOf(await turn(3))).toEqual([1, 2]);
  });

  it('corrects a rule in place of the old one and does again only what rests on it, or all for the sentence', async () => {
    const { folder, work, turn, kept } = await pasted(['a', 'b']);
    const first = await turn(0);
    first.say({ cases: [{ ...result(1, 'a'), used: [2] }, result(2, 'b')] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const rule = { ...work().rules!.rules[0]!, number: 2, isJobSentence: false };
    folder.update(work().id, (now) => ({ ...now, panel: { kind: 'correct', rule: 2 }, drafts: { 'correct:2': 'New' } }));
    await folder.keep(work().id, { kind: 'correct', rule, words: 'New', settled: { words: 'New' }, typed: 'New' }, OWNER);
    expect(kept[0]!.job).toEqual({ kind: 'correction', jobPath: work().jobPath, replaces: 2, replacedWords: 'Write quotes', words: 'New' });
    expect(work()).toMatchObject({ panel: null, drafts: {} });
    const second = await turn(1);
    expect(numbersOf(second)).toEqual([1]);
    second.say({ cases: [result(1, 'A')] });
    second.end();
    await waitFor(() => expect(work().run).toBeNull());
    await folder.keep(work().id, { kind: 'correct', rule: work().rules!.rules[0]!, words: 'Newer', settled: { words: 'Newer' }, typed: 'Newer' }, OWNER);
    expect(numbersOf(await turn(2))).toEqual([1, 2]);
  });

  it('keeps the results of an earlier press, which only their own press does again', async () => {
    const { folder, work, turn, paste } = await pasted(['a', 'b']);
    const first = await turn(0);
    first.say({ questions: [question('Tax')], cases: [result(1, '[[Tax]]', ['Tax']), result(2, 'b')] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    paste(['c']);
    const second = await turn(1);
    expect(numbersOf(second)).toEqual([3]);
    second.say({ questions: [question('Tax')], cases: [result(3, '[[Tax]]', ['Tax'])] });
    second.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(earlierCases(work()).map(({ result }) => result?.text)).toEqual(['[[Tax]]', 'b']);
    expect(work()).toMatchObject({ opened: 3, asked: { about: 'Tax' } });
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, OWNER);
    const third = await turn(2);
    expect(numbersOf(third)).toEqual([3]);
    third.say({ cases: [result(3, 'C')] });
    third.end();
    await waitFor(() => expect(work()).toMatchObject({ run: null, left: [] }));
    expect(waitsForRedo(work(), work().cases[0]!)).toBe(true);
    await folder.keep(work().id, { kind: 'wrong', caseId: 3, about: 'Corrected', words: 'shorter' }, OWNER);
    expect(numbersOf(await turn(3))).toEqual([3]);
  });

  it('says why Atlas could not ask, and leaves the pasted text in its field', async () => {
    const { folder, work, calls } = stage(FILES());
    await folder.arrive();
    const failure = { code: 'job-unreadable', detail: '' } as never;
    calls.cases = async () => ({ kind: 'failed', failure });
    folder.update(work().id, (now) => ({ ...now, field: 'a' }));
    await folder.doField(work().id);
    expect(work()).toMatchObject({ field: 'a', failed: true, refusal: failure });
  });

  it('stops every run when another folder opens, and does the rest on the return', async () => {
    const { folder, work, turn } = stage(FILES());
    await folder.arrive();
    folder.update(work().id, (now) => ({ ...now, field: 'a' }));
    void folder.doField(work().id);
    folder.addJob();
    folder.typeFirst('Write letters');
    void folder.begin();
    const [run, first] = [await turn(0), await turn(1)];
    folder.leave();
    expect([run.signal.aborted, first.signal.aborted]).toEqual([true, true]);
    run.say({ cases: [result(1, 'late')] });
    await folder.arrive();
    expect(folder.get().first).toMatchObject({ text: 'Write letters', run: null, trouble: null });
    expect(work()).toMatchObject({ run: null, failed: false, left: [1], cases: [{ text: 'a', result: null }] });
    void folder.goOn(work().id);
    expect(work().run).toBeNull();
    folder.handTo('claude-acp');
    void folder.goOn(work().id);
    expect(numbersOf(await turn(2))).toEqual([1]);
  });

  /** Three real cases, done: the first rests on the tax, the second on the delivery, the third asks about the wrapping. */
  async function ruled() {
    const set = await pasted(['a', 'b', 'c']);
    const rule = (number: number, about: string, words: string) =>
      ({ number, about, question: `${about}?`, words, decidedBy: 'O', typedBy: 'O', day: '2026-12-24', isJobSentence: number === 1, replaces: null });
    const write = async (...rules: JobRules['rules']) => {
      set.calls.job = (_, jobPath) => ok({ jobPath, name: jobPath, rules: [rule(1, 'Quotes', 'Write quotes'), ...rules], notRead: [] });
      await set.folder.reread();
    };
    await write(rule(2, 'Tax', 'Tax is in.'), rule(3, 'Delivery', '3,000'));
    const first = await set.turn(0);
    first.say({ rules: [1, 2, 3], questions: [question('Wrapping')], cases: [{ ...result(1, 'a'), used: [2] }, { ...result(2, 'b'), used: [3] }, result(3, '[[Wrapping]]', ['Wrapping'])] });
    first.end();
    await waitFor(() => expect(set.work().run).toBeNull());
    expect(set.work().left).toEqual([]);
    return { ...set, rule, write };
  }

  it('has what rests on a rule changed outside waiting, and starts nothing', async () => {
    const { folder, work, turns, turn, rule, write } = await ruled();
    await write(rule(3, 'Delivery', '3,000'), rule(4, 'Tax', 'Tax is out.'));
    expect(work().left).toEqual([1]);
    expect(caseState(work(), work().cases[0]!).kind).toBe('left');
    // A rule that answers what a case asks, and one that is gone.
    await write(rule(4, 'Tax', 'Tax is out.'), rule(5, 'Wrapping', 'Paper'));
    expect(work()).toMatchObject({ left: [1, 2, 3], run: null });
    expect(openQuestions(work())).toEqual([]);
    expect(turns).toHaveLength(1);
    void folder.goOn(work().id);
    expect(numbersOf(await turn(1))).toEqual([1, 2, 3]);
  });

  it('leaves the results alone when the same words only stand under another name or number', async () => {
    const { work, rule, write } = await ruled();
    await write({ ...rule(2, 'Delivery', '3,000') }, { ...rule(4, 'Tax', 'Tax is in.'), decidedBy: 'Someone', replaces: 2 });
    expect(work().left).toEqual([]);
    expect(work().cases.map((one) => one.result!.used)).toEqual([[4], [2], []]);
    await write({ ...rule(2, 'Delivery', '4,000') }, rule(4, 'Tax', 'Tax is in.'));
    expect(work().left).toEqual([2]);
  });

  it('starts nothing for a keep that ends after its folder was left', async () => {
    const { folder, calls, work, turns, files } = await tried();
    const { keep } = calls;
    let write: (() => void) | null = null;
    calls.keep = async (...said) => {
      await new Promise<void>((resolve) => { write = resolve; });
      return keep(...said);
    };
    const keeping = folder.keep(work().id, { kind: 'answer', words: 'It is included.', settled: { words: 'It is included.' }, typed: 'It is included.' }, OWNER);
    await waitFor(() => expect(write).not.toBeNull());
    folder.leave();
    write!();
    await keeping;
    expect(files.Quotes).toContain('It is included.');
    expect(turns).toHaveLength(1);
    expect(work()).toMatchObject({ run: null, left: [1, 2] });
  });

  it('holds what was typed and is nowhere else, so quitting asks', async () => {
    const { folder, work, turn } = stage({ Quotes: ['Write quotes', 'Tax is in.'] });
    await folder.arrive();
    expect(holdsKeptWords()).toBe(false);
    const typed = (type: () => void, take: () => void) => {
      type();
      expect(holdsKeptWords()).toBe(true);
      take();
      expect(holdsKeptWords()).toBe(false);
    };
    const id = work().id;
    typed(() => folder.typeFirst('Write letters'), () => folder.typeFirst(' '));
    typed(() => folder.update(id, (now) => ({ ...now, drafts: { 'correct:2': 'Tax is out.' } })), () => folder.update(id, (now) => ({ ...now, drafts: {} })));
    folder.update(id, (now) => ({ ...now, field: 'a' }));
    expect(holdsKeptWords()).toBe(true);
    void folder.doField(id);
    const run = await turn(0);
    run.say({ cases: [result(1, 'by [[Day]]', [], ['Day'])] });
    run.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(holdsKeptWords()).toBe(false);
    // A blank filled by hand is safe once the result was copied with it.
    typed(() => folder.update(id, (now) => withFilled(now, 1, 'day', 'Monday')), () => folder.update(id, (now) => withCopied(now, 1, textToCopy(now, now.cases[0]!)!)));
  });

  it('names the one who decided and the one who typed, and signs with the one who typed', async () => {
    const { folder, work, kept } = await tried();
    folder.typeName('Manager');
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' }, typed: 'yes' }, { decidedBy: 'Owner', typedBy: 'Manager' });
    expect(kept).toMatchObject([{ decidedBy: 'Owner', typedBy: 'Manager' }]);
    expect([preference.signs, folder.get().who]).toEqual(['Manager', '']);
  });

  it('signs with no name after the first answer is taken back, and puts the name in its field', async () => {
    const { folder, work } = await tried();
    const said = (words: string) => ({ kind: 'answer', words, settled: { words }, typed: words } as const);
    const first = await folder.keep(work().id, said('yes'), OWNER);
    await folder.undo(first!);
    expect([preference.signs, folder.get().who]).toEqual([null, 'Owner']);
    // One chosen since stays, and so does the one that stood before a keep.
    const again = await folder.keep(work().id, said('yes'), OWNER);
    preference.signs = 'Manager';
    await folder.undo(again!);
    expect(preference.signs).toBe('Manager');
    const later = await folder.keep(work().id, said('yes'), { decidedBy: 'Owner', typedBy: 'Manager' });
    await folder.undo(later!);
    expect(preference.signs).toBe('Manager');
  });

  it('keeps the page past its window while a run is on and until its result is copied', async () => {
    const { folder, work, turn } = stage({ Quotes: ['Write quotes', 'Tax is in.'] });
    await folder.arrive();
    expect(forClosedWindow().isHeld).toBe(false);
    folder.update(work().id, (now) => ({ ...now, field: 'a' }));
    void folder.doField(work().id);
    const run = await turn(0);
    expect(forClosedWindow().isHeld).toBe(true);
    run.say({ cases: [result(1, 'by Monday', [], [])] });
    run.end();
    await waitFor(() => expect(work().run).toBeNull());
    expect(forClosedWindow().isHeld).toBe(true);
    folder.update(work().id, (now) => withCopied(now, 1, textToCopy(now, now.cases[0]!)!));
    expect(forClosedWindow().isHeld).toBe(false);
  });

  it('holds a job nothing was saved of', async () => {
    const { folder, work } = await tried();
    expect(holdsKeptWords()).toBe(true);
    await folder.keep(work().id, { kind: 'sentence' }, OWNER);
    expect(holdsKeptWords()).toBe(false);
  });

  it('forgets what was typed about a rule that is taken back', async () => {
    const { folder, work } = await tried();
    const kept = await folder.keep(work().id, { kind: 'answer', words: 'It is included.', settled: { words: 'It is included.' }, typed: 'It is included.' }, OWNER);
    folder.update(work().id, (now) => ({ ...now, panel: { kind: 'correct', rule: kept!.rule }, drafts: { ...now.drafts, [`correct:${kept!.rule}`]: 'It is not.' } }));
    await folder.undo(kept!);
    expect(work()).toMatchObject({ panel: null, drafts: { 'ask:tax': 'It is included.' } });
    expect(work().drafts).not.toHaveProperty([`correct:${kept!.rule}`]);
  });
});

describe('a job itself', () => {
  const three = async () => {
    preference.used = ['A', 'B', 'C'];
    const set = stage({ A: ['a'], B: ['b'], C: ['c'] });
    await set.folder.arrive();
    const names = () => set.folder.get().works!.map(({ name }) => name);
    const idOf = (name: string) => set.folder.get().works!.find((work) => work.name === name)!.id;
    return { ...set, names, idOf };
  };

  it('gets no name another job has, also one nothing is kept of, and its own again is no change', async () => {
    const { folder, idOf } = await three();
    await expect(folder.askRename(idOf('A'), ' b ')).rejects.toBeInstanceOf(JobNameTaken);
    expect(await folder.askRename(idOf('A'), ' A ')).toBeNull();
    expect(await folder.askRename(idOf('A'), '  ')).toBeNull();
    expect(await folder.askRename(idOf('A'), 'Orders ')).toEqual({ workId: idOf('A'), from: 'A', to: 'Orders', file: { path: 'A', before: 'A', after: 'Orders' } });
    expect(folder.work(idOf('A'))!.name).toBe('A');

    const { folder: other, work } = await tried();
    expect(await other.askRename(work().id, 'Orders')).toMatchObject({ to: 'Orders', file: null });
  });

  it('taken out opens the one after it, else the one before, and put back it stands where it stood', async () => {
    const { folder, files, names, idOf } = await three();
    const taken: [string, string | null][] = [['B', 'C'], ['C', 'A'], ['A', null]];
    const removals = [];
    for (const [name, next] of taken) {
      await folder.open(idOf(name));
      delete files[name];
      removals.push(folder.takeOut(idOf(name))!);
      expect(folder.get().open && folder.work(folder.get().open!)!.name).toBe(next);
      expect(preference.used).not.toContain(name);
    }
    expect(names()).toEqual([]);
    for (const removal of removals.reverse()) {
      files[removal.work.name] = ['x'];
      await folder.putBack(removal);
      expect(folder.get().open).toBe(removal.work.id);
    }
    expect(names()).toEqual(['A', 'B', 'C']);
    expect(preference.used[0]).toBe('B');
  });

  it('keeps its conversation when its file goes, and says that a turn it was taken out in has ended', async () => {
    const { folder, files, idOf } = await three();
    const talk = { nonce: 1, sessionId: 's1', state: 'writing' } as const;
    const id = idOf('B');
    folder.update(id, (work) => ({ ...work, talk }));
    const [file] = [files.B!];
    delete files.B;
    await folder.reread();
    expect(folder.work(id)).toMatchObject({ file: 'gone', talk });
    const removal = folder.takeOut(id)!;
    files.B = file;
    await folder.putBack(removal);
    expect(folder.work(id)!.talk).toEqual({ ...talk, state: 'ended' });
  });

  it('taken out while it works stops, and comes back with its results, its words and what was left', async () => {
    const { folder, files, turn, work } = await pasted(['one', 'two']);
    const run = await turn(0);
    run.say({ cases: [result(1, 'done')] });
    await waitFor(() => expect(work().cases[0]!.result).not.toBeNull());
    folder.update(work().id, (now) => ({ ...now, field: 'half typed' }));
    const { id } = work();
    delete files.Quotes;
    const removal = folder.takeOut(id)!;
    expect(run.signal.aborted).toBe(true);
    expect(folder.get()).toMatchObject({ works: [], open: null });
    expect(preference.split).toEqual([]);
    files.Quotes = ['Write quotes'];
    await folder.putBack(removal);
    expect(work()).toMatchObject({ id, file: 'there', field: 'half typed', run: null, left: [2], split: true });
    expect(work().cases.map((one) => one.result?.text)).toEqual(['done', undefined]);
    expect(preference.split).toEqual(['Quotes']);
  });

  it('is not brought back by a list that was read while its file stood', async () => {
    const { folder, calls, names, idOf, files } = await three();
    let answer = () => {};
    const { jobs } = calls;
    calls.jobs = (root) => { const old = jobs(root); return new Promise((resolve) => { answer = () => void old.then(resolve); }); };
    const reading = folder.reread();
    delete files.A;
    folder.takeOut(idOf('A'));
    answer();
    await reading;
    expect(names()).toEqual(['B', 'C']);
  });
});

describe('a job started from a work of the folder', () => {
  const ORDER = { path: 'organization/work/order', title: 'Bean order', text: 'Bean order\nArrival: Friday\n', leftOut: 'order day (Monday, Tuesday)' };
  const CLOSING = { path: 'organization/work/closing', title: 'Closing', text: 'Closing', leftOut: null };
  beforeEach(() => clearKeptWords());

  it('fills the field, sends nothing, and gives the job its work once an answer is kept', async () => {
    const { folder, turns, turn, kept, work } = stage();
    await folder.arrive();
    folder.bringWork('visit', ORDER);
    expect(folder.get()).toMatchObject({ adding: true, first: { text: ORDER.text, work: ORDER, offered: null } });
    expect(holdsKeptWords()).toBe(false);
    expect(turns).toHaveLength(0);

    // Taking its empty line away is no word of the person's own.
    folder.typeFirst(ORDER.text.trim());
    expect(holdsKeptWords()).toBe(false);
    folder.typeFirst(`${ORDER.text}order day: Monday`);
    expect(holdsKeptWords()).toBe(true);
    void folder.begin();
    const first = await turn(0);
    first.say({ job: JOB, cases: [result(1, 'x')], questions: [] });
    await waitFor(() => expect(folder.get().works).toHaveLength(1));
    first.end();
    expect(work().work).toEqual({ path: ORDER.path, title: ORDER.title });
    await folder.keep(work().id, { kind: 'sentence' }, OWNER);
    expect(kept[0]!.job).toMatchObject({ kind: 'new', work: ORDER.path });
    expect(folder.get().first).toMatchObject({ text: '', work: null });
  });

  it('brings a work once a visit, and never over words a person typed', async () => {
    const { folder } = stage({ Quotes: ['Write quotes'] });
    await folder.arrive();
    folder.addJob();
    folder.typeFirst('Half a sen');
    folder.leaveAdding();
    folder.bringWork('visit', ORDER);
    expect(folder.get()).toMatchObject({ adding: true, first: { text: 'Half a sen', work: null, offered: ORDER } });
    folder.fillWithOffered();
    expect(folder.get().first).toMatchObject({ text: ORDER.text, work: ORDER, offered: null });

    // Coming back to the same visit fills nothing again; a new one changes what nobody touched.
    folder.typeFirst(' ');
    expect(folder.get().first).toMatchObject({ work: null, offered: null });
    folder.bringWork('visit', ORDER);
    expect(folder.get().first.work).toBeNull();
    folder.bringWork('another', ORDER);
    folder.bringWork('third', CLOSING);
    expect(folder.get().first).toMatchObject({ text: 'Closing', work: CLOSING });
  });

  it('is offered beside a run that goes on, which it does not change', async () => {
    const { folder, turn } = stage();
    await folder.arrive();
    folder.typeFirst('Write letters');
    void folder.begin();
    await turn(0);
    folder.bringWork('visit', ORDER);
    folder.fillWithOffered();
    expect(folder.get().first).toMatchObject({ text: 'Write letters', offered: ORDER, work: null });
    expect(folder.get().first.run).not.toBeNull();
  });

  it('leaves nothing after Cancel but words a person typed', async () => {
    const { folder } = stage({ Quotes: ['Write quotes'] });
    // The work is brought before the first list came.
    const arriving = folder.arrive();
    folder.bringWork('visit', ORDER);
    await arriving;
    expect(folder.get()).toMatchObject({ adding: true, first: { work: ORDER } });
    expect(folder.work(folder.get().open!)!.name).toBe('Quotes');
    folder.leaveAdding();
    expect(folder.get()).toMatchObject({ adding: false, first: { text: '', work: null } });
    folder.bringWork('another', ORDER);
    folder.typeFirst(`${ORDER.text}!`);
    folder.leaveAdding();
    expect(folder.get().first).toMatchObject({ text: `${ORDER.text}!`, work: ORDER });
    // A job that was there already is chosen for the work: the words stay, about no work.
    folder.letWorkGo();
    expect(folder.get().first).toMatchObject({ text: `${ORDER.text}!`, work: null });
  });

  it('is the work its file names: another list gives it, and takes it away', async () => {
    const { folder, works, work, kept, files } = stage({ Quotes: ['Write quotes'] });
    const named = { path: ORDER.path, title: ORDER.title };
    works.Quotes = named;
    await folder.arrive();
    expect(work().work).toEqual(named);
    // Written again after its file went, it still says so.
    delete files.Quotes;
    await folder.reread();
    await folder.keep(work().id, { kind: 'add', about: 'Tax', words: 'Included' }, OWNER);
    expect(kept[0]!.job).toMatchObject({ kind: 'new', work: ORDER.path });
    delete works.Quotes;
    await folder.reread();
    expect(work().work).toBeNull();
  });
});
