import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CaseAgain, CaseResult, JobAnswer, JobAsk, JobPrompt, JobQuestion, JobRules } from '@/shared/contract/organization';
import type { JobAnswerToKeep } from '@/shared/lib/organization/taught-jobs';

import { blankLook, listedCases, nothingLeftToAsk, openQuestions } from './job-work';
import { TeachFolder, type TeachCalls } from './teach-folder';

const waitFor = (check: () => void) => vi.waitFor(check, { interval: 1 });

/** Rust and the agent program are stand-ins: a line is the JSON of the answer read once it came. */

const preference = vi.hoisted(() => ({ signs: null as string | null, used: [] as string[] }));
vi.mock('@/shared/lib/preferences/taught-job-preference', () => ({
  composedPath: (path: string) => path.normalize('NFC'),
  readTaughtJobPreference: () => preference,
  keepSignature: (_: string, signs: string) => { preference.signs = signs; },
  noteJobUsed: (_: string, path: string) => { preference.used = [path, ...preference.used.filter((other) => other !== path)]; },
}));

const ok = <Value>(value: Value) => Promise.resolve({ kind: 'ok' as const, value });
const RECEIPT = { created: [], changed: [] };

interface Turn { ask: Ask; say: (answer: Partial<JobAnswer>) => void; end: (outcome?: 'finished' | 'failed') => void; signal: AbortSignal }
type Ask = Extract<JobAsk, { kind: 'cases' }>['cases'] | { kind: 'first' };

function stage(files: Record<string, string[]> = {}) {
  const turns: Turn[] = [];
  const kept: JobAnswerToKeep[] = [];
  const asks: Ask[] = [];
  const rulesOf = (jobPath: string): JobRules => ({
    jobPath, name: jobPath, notRead: [],
    rules: (files[jobPath] ?? []).map((words, at) => ({ number: at + 1, about: 'a', question: null, words, decidedBy: 'O', typedBy: 'O', day: '2026-12-24', isJobSentence: at === 0, replaces: null })),
  });
  const prompt = (cases: JobPrompt['cases'], rest = ''): JobPrompt => ({ prompt: String(asks.length - 1), run: 'r', cases, total: cases.length, rest });
  const calls: TeachCalls = {
    now: () => 0,
    jobs: () => ok({ jobs: Object.keys(files).map((jobPath) => ({ jobPath, name: jobPath, rules: 1, notRead: 0, lastDay: '2026-12-24' })), notRead: [] }),
    job: (_, jobPath) => ok(rulesOf(jobPath)),
    first: () => { asks.push({ kind: 'first' }); return ok(prompt([])); },
    cases: (_, __, cases) => {
      asks.push(cases);
      if (cases.kind === 'again') return ok(prompt(cases.cases.map((one) => ({ ...one, note: one.note ?? null }))));
      const parts = cases.text.split('\n\n');
      return ok(prompt(parts.slice(0, 24).map((text, at) => ({ number: at + 1, text, note: null })), parts.slice(24).join('\n\n')));
    },
    read: (_, lines) => ok({ job: null, cases: [], questions: [], refusedLines: [], missing: [], rules: [1], ...JSON.parse(lines.at(-1)!) }),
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
    turn: (request, reports, signal) => new Promise<void>((resolve) => {
      const over = (end: Parameters<typeof reports.onEnd>[0]) => { reports.onEnd(end); resolve(); };
      signal.addEventListener('abort', () => over({ outcome: 'stopped' }));
      turns.push({
        ask: asks[Number(request.prompt)]!,
        say: (answer) => reports.onLine(JSON.stringify(answer)),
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
  return { folder, calls, turns, turn, kept, files, work };
}

const result = (number: number, text: string, decide: string[] = [], fill: string[] = []): CaseResult => ({
  number, madeUp: `case ${number}`, text, used: [], doubt: null,
  blanks: [...decide.map((name) => ({ name, end: 'decide' as const })), ...fill.map((name) => ({ name, end: 'fill' as const }))],
});
const question = (about: string, disagree: number[] = []): JobQuestion => ({ about, question: `${about}?`, cases: [], disagree });
const JOB = { name: 'Quotes', stop: null, needs: null };
const againOf = (turn: Turn, number: number) => (turn.ask.kind === 'again' ? turn.ask.cases.find((one) => one.number === number) : undefined);
const numbersOf = (turn: Turn) => (turn.ask.kind === 'again' ? turn.ask.cases.map((one: CaseAgain) => one.number) : []);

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

beforeEach(() => {
  preference.signs = null;
  preference.used = [];
});

describe('a new job', () => {
  it('opens with its first result and asks first what most cases wait for', async () => {
    const { work, first } = await begun();
    expect(work()).toMatchObject({ name: 'Quotes', sentence: 'Write quotes', madeUp: true, jobPath: null });
    expect(openQuestions(work()).map(({ about }) => about)).toEqual(['Tax', 'Price']);
    expect(work().asked).toMatchObject({ about: 'Tax', caseId: 1 });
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
    (await turn(0)).end('failed');
    await waitFor(() => expect(folder.get().first).toMatchObject({ text: 'Write quotes', run: null, trouble: { kind: 'failed' } }));
  });
});

describe('an answer', () => {
  it('stands at once in every waiting blank, is kept with the sentence, and does those cases again', async () => {
    const { folder, work, turn, kept, first } = await begun();
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    await folder.keep(work().id, { kind: 'answer', words: 'It is included.', settled: { words: 'It is included.' } }, 'Owner');

    expect(kept).toEqual([{
      job: { kind: 'new', name: 'Quotes', sentence: 'Write quotes', answer: { about: 'Tax', question: 'Tax?', words: 'It is included.' } },
      decidedBy: 'Owner', typedBy: 'Owner',
    }]);
    expect(preference.signs).toBe('Owner');
    expect(work().rules?.rules).toHaveLength(2);
    expect(blankLook(work(), work().cases[0]!, 'tax')).toEqual({ kind: 'given', words: 'It is included.' });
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
    expect(work().asked).toMatchObject({ about: 'Price', caseId: 2 });
    expect(work().cases[0]!.was).toBe('[[Tax]]');
  });

  it('kept while the last run goes stops it and does what both leave', async () => {
    const { folder, work, turn, turns } = await begun();
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' } }, 'Owner');
    const second = await turn(1);
    second.say({ cases: [result(1, 'done')] });
    await waitFor(() => expect(work().cases[0]!.result?.text).toBe('done'));
    await folder.keep(work().id, { kind: 'answer', words: '15,000', settled: { words: '15,000' } }, 'Someone');
    expect(turns[0]!.signal.aborted && second.signal.aborted).toBe(true);
    expect(numbersOf(await turn(2))).toEqual([2]);
    // Late lines of a stopped run change nothing.
    second.say({ cases: [result(2, 'late')] });
    expect(work().cases[1]!.given).toEqual({ tax: 'yes', price: '15,000' });
  });

  it('stays in the blank when the rewrite fails, and the rest is offered', async () => {
    const { folder, work, turn } = await begun();
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' } }, 'Owner');
    (await turn(1)).end('failed');
    await waitFor(() => expect(work()).toMatchObject({ run: null, failed: true, left: [1, 2] }));
    expect(blankLook(work(), work().cases[0]!, 'tax')).toEqual({ kind: 'given', words: 'yes' });
    void folder.goOn(work().id);
    expect(numbersOf(await turn(2))).toEqual([1, 2]);
  });

  it('is not asked for again, and neither is a blank that differs each time', async () => {
    const { folder, work, turn } = await begun();
    await folder.keep(work().id, { kind: 'answer', words: 'It differs.', settled: 'differs' }, 'Owner');
    expect(blankLook(work(), work().cases[0]!, 'tax')).toEqual({ kind: 'fill', words: null });
    (await turn(1)).say({ questions: [question('tax')], cases: [result(1, '[[tax]]', ['tax'])] });
    await waitFor(() => expect(work().cases[0]!.redoing).toBe(false));
    expect(openQuestions(work()).map(({ about }) => about)).toEqual(['Price']);
  });

  it('is asked for again when two rules disagree', async () => {
    const { folder, work, turn } = await begun();
    await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' } }, 'Owner');
    (await turn(1)).say({ questions: [question('Tax', [1, 2])], cases: [result(1, '[[Tax]]', ['Tax'])] });
    await waitFor(() => expect(openQuestions(work()).some(({ disagree }) => disagree.length === 2)).toBe(true));
  });

  it('taken back leaves the job with nothing kept, its question open and every result as it stood', async () => {
    const { folder, work, turn, turns, files, first } = await begun();
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const stood = work().cases.map(({ result }) => result);
    const write = await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' } }, 'Owner');
    const again = await turn(1);
    again.say({ cases: [result(1, 'Included')], rules: [1, 2] });
    await waitFor(() => expect(work().cases[0]!.result?.text).toBe('Included'));
    await folder.undo(write!);
    expect(again.signal.aborted).toBe(true);
    expect(work().cases.map(({ result }) => result)).toEqual(stood);
    expect(work()).toMatchObject({ run: null, left: [], failed: false, settled: {} });
    expect(turns).toHaveLength(2);
    expect(files).toEqual({});
    expect(work()).toMatchObject({ jobPath: null, rules: null, sentence: 'Write quotes' });
    expect(openQuestions(work()).map(({ about }) => about)).toContain('Tax');
  });

  it('taken back does again only a case put in since', async () => {
    const { folder, work, turn, first } = await begun();
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const write = await folder.keep(work().id, { kind: 'answer', words: 'yes', settled: { words: 'yes' } }, 'Owner');
    folder.update(work().id, (now) => ({ ...now, field: 'pasted' }));
    void folder.doField(work().id);
    await turn(2);
    await folder.undo(write!);
    expect(work().cases.map(({ text }) => text)).toEqual(['pasted']);
    expect(numbersOf(await turn(3))).toEqual([3]);
  });

  it('to a job nothing is kept of writes its sentence anew, which every result was not made under', async () => {
    const { folder, work, turn } = await begun();
    const rule = { number: 1, about: 'Quotes', question: null, words: 'Write quotes', decidedBy: '', typedBy: '', day: '', isJobSentence: true, replaces: null };
    await folder.keep(work().id, { kind: 'correct', rule, words: 'Write short quotes', settled: { words: '' } }, 'Owner');
    expect(againOf(await turn(1), 1)?.now?.rules).toEqual([]);
  });
});

describe('a job in use', () => {
  const FILES = () => ({ Quotes: ['Write quotes'], Mail: ['Answer mail'] });

  it('opens the last one used, with the others behind it', async () => {
    preference.used = ['Mail'];
    const { folder, work } = stage(FILES());
    await folder.arrive();
    expect(work().name).toBe('Mail');
    expect(folder.get().works?.map(({ name }) => name)).toEqual(['Mail', 'Quotes']);
    await folder.open(folder.get().works![1]!.id);
    expect(folder.get().works?.map(({ name }) => name)).toEqual(['Mail', 'Quotes']);
    await folder.arrive();
    expect(folder.get().works?.map(({ name }) => name)).toEqual(['Quotes', 'Mail']);
  });

  it('does thirty pasted cases in two requests and offers what a stop left', async () => {
    const { folder, work, turn } = stage(FILES());
    await folder.arrive();
    folder.update(work().id, (now) => ({ ...now, field: Array.from({ length: 30 }, (_, at) => `c${at}`).join('\n\n') }));
    void folder.doField(work().id);
    const first = await turn(0);
    expect(numbersOf(first)).toHaveLength(24);
    first.say({ cases: numbersOf(first).map((number) => result(number, 'x')) });
    first.end();
    const second = await turn(1);
    expect(numbersOf(second)).toEqual([25, 26, 27, 28, 29, 30]);
    second.say({ cases: [result(25, 'x')], refusedLines: [{ line: 2, case: 26, reason: 'rule-not-given' }] });
    await waitFor(() => expect(listedCases(work())).toHaveLength(26));
    folder.stop(work().id);
    expect(work()).toMatchObject({ field: '', run: null, failed: false, madeUp: false, left: [26, 27, 28, 29, 30] });
  });

  it('keeps a correction about its case, and one try of a single case keeps nothing', async () => {
    const { folder, work, turn, kept } = stage(FILES());
    await folder.arrive();
    folder.update(work().id, (now) => ({ ...now, field: 'hello [[x]] there\n\nsecond' }));
    void folder.doField(work().id);
    const first = await turn(0);
    first.say({ cases: [result(1, 'a'), result(2, 'b')] });
    first.end();
    await waitFor(() => expect(nothingLeftToAsk(work())).toBe(true));
    void folder.redoOne(work().id, 2, 'shorter');
    const single = await turn(1);
    expect(single.ask).toEqual({ kind: 'again', cases: [{ number: 2, text: 'second', note: 'shorter', now: { text: 'b', questions: [], rules: [1] } }] });
    void folder.redoOne(work().id, 2, ' ');
    expect(againOf(await turn(2), 2)).toEqual({ number: 2, text: 'second', note: null, now: null });
    expect(kept).toEqual([]);
    await folder.keep(work().id, { kind: 'wrong', about: 'Corrected after a result', words: 'no greeting' }, 'Owner');
    expect(kept[0]!.job).toMatchObject({ kind: 'kept', answer: { about: 'Corrected after a result', question: null, words: 'no greeting' } });
    expect(numbersOf(await turn(3))).toEqual([1, 2]);
  });

  it('corrects a rule in place of the old one and does every case again', async () => {
    const { folder, work, turn, kept } = stage(FILES());
    await folder.arrive();
    folder.update(work().id, (now) => ({ ...now, field: 'a\n\nb' }));
    void folder.doField(work().id);
    const first = await turn(0);
    first.say({ cases: [result(1, 'a'), result(2, 'b')] });
    first.end();
    await waitFor(() => expect(work().run).toBeNull());
    const rule = work().rules!.rules[0]!;
    folder.update(work().id, (now) => ({ ...now, panel: { kind: 'correct', rule: 1 }, drafts: { 'correct:1': 'New' } }));
    await folder.keep(work().id, { kind: 'correct', rule, words: 'New', settled: { words: 'New' } }, 'Owner');
    expect(kept[0]!.job).toEqual({ kind: 'correction', jobPath: work().jobPath, replaces: 1, words: 'New' });
    expect(work()).toMatchObject({ panel: null, drafts: {} });
    expect(numbersOf(await turn(1))).toEqual([1, 2]);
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

  it('stops every run and says no more once its folder closed', async () => {
    const { folder, work, turn } = stage(FILES());
    await folder.arrive();
    folder.update(work().id, (now) => ({ ...now, field: 'a' }));
    void folder.doField(work().id);
    const run = await turn(0);
    const last = folder.get();
    folder.end();
    expect(run.signal.aborted).toBe(true);
    run.say({ cases: [result(1, 'late')] });
    expect(folder.get()).toBe(last);
  });
});
