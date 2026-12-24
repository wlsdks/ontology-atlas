import type { QuietTurnEnd, QuietTurnReports, QuietTurnRequest } from '@/features/acp-session';
import type { AskedJob, CaseAgain, JobAnswer, JobEntry, JobList, JobStop } from '@/shared/contract/organization';
import type {
  firstJobRequest, jobCasesRequest, JobAnswerToKeep, KeptJobAnswer, readJobAnswer, SaidWords, taughtJob, taughtJobs,
} from '@/shared/lib/organization/taught-jobs';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { composedPath, keepSignature, noteJobUsed, readTaughtJobPreference } from '@/shared/lib/preferences/taught-job-preference';
import type { HandReceipt } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import {
  asBefore, draftKey, newCase, newWork, withAnswer, WHO, without, withQuestion, withResult, type BeforeKeep, type JobWork, type Settled, type TaughtCase,
} from './job-work';
import { blankKey } from './result-text';

/** The most cases one request takes, as Rust has it. */
const CASES_PER_REQUEST = 24;

/** The calls that leave the page, so a test can stand in for them. */
export interface TeachCalls {
  jobs: typeof taughtJobs;
  job: typeof taughtJob;
  first: typeof firstJobRequest;
  cases: typeof jobCasesRequest;
  read: typeof readJobAnswer;
  keep: (rootPath: string, answer: JobAnswerToKeep) => Promise<KeptJobAnswer | null>;
  undo: (rootPath: string, receipt: HandReceipt) => Promise<void>;
  turn: (request: QuietTurnRequest, reports: QuietTurnReports, signal: AbortSignal) => Promise<void>;
  now: () => number;
}

/** Why the job of the first screen was not begun. It stands until its text changes. */
export type JobTrouble = { kind: 'refused'; stop: JobStop } | { kind: 'needs'; thing: string } | { kind: 'failed'; refusal: unknown };

export interface FirstScreen {
  text: string;
  run: JobWork['run'];
  trouble: JobTrouble | null;
}

export interface TeachState {
  /** `null` until the folder's jobs were read once. */
  works: readonly JobWork[] | null;
  /** The jobs could not be read. */
  unread: boolean;
  /** Files among the jobs that do not read as one, by path. */
  notRead: readonly string[];
  /** The job on screen, or behind the first screen while a job is added. */
  open: string | null;
  /** The first screen stands over the open job. */
  adding: boolean;
  first: FirstScreen;
}

/** What a kept answer changed, for its Undo. */
export interface KeptWrite {
  workId: string;
  receipt: HandReceipt;
  /** The words the page's line names it by. */
  words: string;
  /** The keep made the job's file, so its Undo leaves the job with nothing kept. */
  madeFile: boolean;
  /** `null` for a keep that changes no result. */
  before: BeforeKeep | null;
}

/** What a person keeps, and what it is said about. */
export type ToKeep =
  | { kind: 'answer'; words: string; settled: Settled }
  | { kind: 'wrong'; about: string; words: string }
  | { kind: 'correct'; rule: JobEntry; words: string; settled: Settled }
  | { kind: 'sentence' };

const NO_FIRST: FirstScreen = { text: '', run: null, trouble: null };

/**
 * The jobs of one open folder and the work on them, held in memory while the folder is open: leaving
 * the page and coming back shows the same work, and a running turn goes on. Each job has at most one
 * run. `end` stops them all, when another folder opens.
 */
export class TeachFolder {
  readonly rootPath: string;
  private runtimeId: string | null = null;
  private readonly calls: TeachCalls;
  private state: TeachState = { works: null, unread: false, notRead: [], open: null, adding: false, first: NO_FIRST };
  private readonly listeners = new Set<() => void>();
  /** The controller of each job's run; the first screen's under `null`. */
  private readonly running = new Map<string | null, AbortController>();
  private ids = 0;
  private listing = 0;
  private ended = false;

  constructor(rootPath: string, calls: TeachCalls) {
    this.rootPath = rootPath;
    this.calls = calls;
  }

  /** The program a run is handed to, as the chat chose it; the page keeps it up to date. */
  handTo(runtimeId: string | null): void {
    this.runtimeId = runtimeId;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  readonly get = (): TeachState => this.state;

  end(): void {
    this.ended = true;
    for (const run of this.running.values()) run.abort();
    this.running.clear();
  }

  private set(change: Partial<TeachState>): void {
    if (this.ended) return;
    this.state = { ...this.state, ...change };
    for (const listener of [...this.listeners]) listener();
  }

  work(id: string): JobWork | null {
    return this.state.works?.find((work) => work.id === id) ?? null;
  }

  update(id: string, change: (work: JobWork) => JobWork): void {
    const { works } = this.state;
    if (works) this.set({ works: works.map((work) => (work.id === id ? change(work) : work)) });
  }

  private nextId(): string {
    this.ids += 1;
    return `job-${this.ids}`;
  }

  /* ---------- the jobs of the folder ---------- */

  /** The page opened: the jobs in the order they were last used, which then stays while it is open. */
  async arrive(): Promise<void> {
    const isFirst = this.state.works === null;
    if (!isFirst) this.set({ works: this.byUse(this.state.works ?? []) });
    await this.reread();
    if (!isFirst || this.state.works === null) return;
    const works = this.byUse(this.state.works);
    this.set({ works });
    // A person who began to type meanwhile stays where they are.
    if (works[0] && !this.state.first.text && this.state.open === null) await this.open(works[0].id);
  }

  private byUse(works: readonly JobWork[]): JobWork[] {
    const { used } = readTaughtJobPreference(this.rootPath);
    const place = (work: JobWork) => {
      // A job with nothing kept yet is the one begun last.
      if (work.jobPath === null) return -1;
      const at = used.indexOf(composedPath(work.jobPath));
      return at < 0 ? used.length : at;
    };
    return [...works].sort((a, b) => place(a) - place(b));
  }

  /** Reads the jobs again, as after a change of the folder, and the open one's rules. */
  async reread(): Promise<void> {
    this.listing += 1;
    const listing = this.listing;
    const reply = await this.calls.jobs(this.rootPath);
    if (listing !== this.listing) return;
    if (reply.kind === 'failed') {
      this.set({ unread: this.state.works === null });
      return;
    }
    this.takeList(reply.value);
    const open = this.state.open === null ? null : this.work(this.state.open);
    if (open?.jobPath) await this.readRules(open.id);
  }

  private takeList(list: JobList): void {
    const known = new Map((this.state.works ?? []).flatMap((work) => (work.jobPath === null ? [] : [[composedPath(work.jobPath), work]])));
    const listed = new Map(list.jobs.map((job) => [composedPath(job.jobPath), job]));
    const kept = (this.state.works ?? []).flatMap((work) => {
      if (work.jobPath === null) return [work];
      const job = listed.get(composedPath(work.jobPath));
      return job ? [work.name === job.name ? work : { ...work, name: job.name }] : [];
    });
    const found = [...list.jobs]
      .filter((job) => !known.has(composedPath(job.jobPath)))
      .sort((a, b) => compareText(b.lastDay ?? '', a.lastDay ?? '') || compareText(a.name, b.name))
      .map((job) => newWork(this.nextId(), job.name, job.jobPath));
    const works = [...kept, ...found];
    for (const [id, run] of this.running) {
      if (id === null || works.some((work) => work.id === id)) continue;
      run.abort();
      this.running.delete(id);
    }
    const { open } = this.state;
    this.set({
      works,
      unread: false,
      notRead: list.notRead.map(({ jobPath }) => jobPath),
      open: open === null || works.some((work) => work.id === open) ? open : works[0]?.id ?? null,
    });
  }

  private async readRules(id: string): Promise<void> {
    const path = this.work(id)?.jobPath;
    if (!path) return;
    const reply = await this.calls.job(this.rootPath, path);
    if (reply.kind === 'ok') this.update(id, (work) => (work.jobPath === path ? { ...work, name: reply.value.name, rules: reply.value } : work));
  }

  async open(id: string): Promise<void> {
    this.set({ open: id, adding: false });
    const path = this.work(id)?.jobPath;
    if (path) noteJobUsed(this.rootPath, path);
    await this.readRules(id);
  }

  addJob(): void {
    this.set({ adding: true });
  }

  /** Back from the first screen to the job behind it; what was typed there stays. */
  leaveAdding(): void {
    if (this.state.open !== null) this.set({ adding: false });
  }

  /* ---------- the first screen ---------- */

  typeFirst(text: string): void {
    this.set({ first: { ...this.state.first, text, trouble: null } });
  }

  /** Hands the sentence over. The first result opens the job; until then the first screen stays. */
  async begin(): Promise<void> {
    const sentence = this.state.first.text.trim();
    const runtimeId = this.runtimeId;
    if (!sentence || !runtimeId || this.state.first.run) return;
    const controller = this.start(null);
    const { signal } = controller;
    this.set({ first: { text: this.state.first.text, trouble: null, run: { startedAt: this.calls.now(), downloadedMb: null, isFirst: true } } });
    const over = (trouble: JobTrouble | null) => {
      this.stopRun(null);
      this.set({ first: { ...this.state.first, run: null, trouble } });
    };
    const request = await this.calls.first(this.rootPath, sentence);
    if (signal.aborted) return;
    if (request.kind === 'failed') return over({ kind: 'failed', refusal: request.failure });

    let id: string | null = null;
    const done = new Set<number>();
    const end = await this.answer(request.value, runtimeId, signal, (answer) => {
      const { job } = answer;
      if (job?.stop) return over({ kind: 'refused', stop: job.stop });
      if (job?.needs) return over({ kind: 'needs', thing: job.needs });
      if (!job || answer.cases.length === 0) return undefined;
      if (id === null) {
        id = this.nextId();
        const run = this.state.first.run;
        this.running.delete(null);
        this.running.set(id, controller);
        const work: JobWork = { ...newWork(id, job.name, null), sentence, madeUp: true, run };
        // A job the person went back to meanwhile stays open.
        const isShown = this.state.adding || this.state.open === null;
        this.set({ works: [work, ...(this.state.works ?? [])], open: isShown ? id : this.state.open, adding: false, first: NO_FIRST });
      }
      this.takeAnswer(id, answer, done);
      return undefined;
    }, (megabytes) => this.downloading(id, megabytes));
    if (signal.aborted) return;
    if (id === null) return over({ kind: 'failed', refusal: null });
    this.finish(id, end.outcome === 'failed');
  }

  stopFirst(): void {
    this.stopRun(null);
    this.set({ first: { ...this.state.first, run: null } });
  }

  /* ---------- runs ---------- */

  private start(id: string | null): AbortController {
    this.running.get(id)?.abort();
    const controller = new AbortController();
    this.running.set(id, controller);
    return controller;
  }

  private stopRun(id: string | null): void {
    this.running.get(id)?.abort();
    this.running.delete(id);
  }

  private downloading(id: string | null, downloadedMb: number | null): void {
    const told = (run: JobWork['run']) => run && { ...run, downloadedMb };
    if (id === null) this.set({ first: { ...this.state.first, run: told(this.state.first.run) } });
    else this.update(id, (work) => ({ ...work, run: told(work.run) }));
  }

  /** Sends one prompt and hands over what its lines are read as, each time one more came. */
  private async answer(
    { prompt, run }: { prompt: string; run: string },
    runtimeId: string,
    signal: AbortSignal,
    onAnswer: (answer: JobAnswer) => void,
    onDownload: (megabytes: number | null) => void,
  ): Promise<QuietTurnEnd> {
    const lines: string[] = [];
    let read = 0;
    let reading = Promise.resolve();
    const end = await new Promise<QuietTurnEnd>((resolve) => {
      void this.calls.turn({ runtimeId, folder: this.rootPath, prompt }, {
        onDownload: (megabytes) => {
          if (!signal.aborted) onDownload(megabytes);
        },
        onAnswering: () => undefined,
        onDiagnostic: () => undefined,
        onLine: (line) => {
          lines.push(line);
          reading = reading.then(async () => {
            // Lines that came while the last ones were read are read at once.
            if (signal.aborted || read === lines.length) return;
            const upTo = lines.slice();
            const reply = await this.calls.read(run, upTo);
            if (signal.aborted || reply.kind === 'failed') return;
            read = upTo.length;
            onAnswer(reply.value);
          });
        },
        onEnd: resolve,
      }, signal);
    });
    await reading;
    return end;
  }

  /** Puts each case that `done` does not hold yet in its place, and says why one is not shown. */
  private takeAnswer(id: string, answer: JobAnswer, done: Set<number>): void {
    this.update(id, (work) => {
      let next = work;
      for (const result of answer.cases) {
        if (done.has(result.number)) continue;
        done.add(result.number);
        next = withResult(next, result.number, result, answer);
      }
      const refused = new Map(answer.refusedLines.flatMap(({ case: number, reason }) => (number === null || done.has(number) ? [] : [[number, reason]])));
      if (refused.size === 0) return next;
      return { ...next, cases: next.cases.map((one) => (one.result === null && refused.has(one.id) ? { ...one, held: refused.get(one.id)!, redoing: false } : one)) };
    });
  }

  private finish(id: string, failed: boolean, refusal: unknown = null): void {
    this.running.delete(id);
    this.update(id, (work) => {
      // A case whose answer is not shown has its own way to try again.
      const left = work.left.filter((number) => work.cases.find((one) => one.id === number)?.held === null);
      return withQuestion({ ...work, run: null, left, failed: failed || left.length > 0, refusal, cases: work.cases.map((one) => ({ ...one, redoing: false })) });
    });
  }

  /**
   * Does `ids` again, and with them what a run still going had left. Each starts from the result it has,
   * so only what a new rule touches changes. `single` is a person's try of one case: without a note of
   * theirs it is done from the start, since its result would only be copied.
   */
  private async redo(id: string, ids: readonly number[], single: { note: string | null } | null = null): Promise<void> {
    const work = this.work(id);
    if (!work) return;
    this.stopRun(id);
    const asked = new Set([...work.left, ...ids]);
    const left = work.cases.filter((one) => asked.has(one.id)).map((one) => one.id);
    const runtimeId = this.runtimeId;
    if (left.length === 0 || !runtimeId) {
      this.update(id, (now) => ({ ...now, left, run: null, failed: false, cases: now.cases.map((one) => ({ ...one, redoing: false })) }));
      return;
    }
    const { signal } = this.start(id);
    this.update(id, (now) => ({
      ...now,
      left,
      failed: false,
      run: { startedAt: this.calls.now(), downloadedMb: null, isFirst: false },
      cases: now.cases.map((one) => ({ ...one, redoing: asked.has(one.id) })),
    }));
    for (let at = 0; at < left.length; at += CASES_PER_REQUEST) {
      const job = this.askedJob(id);
      const numbers = new Set(left.slice(at, at + CASES_PER_REQUEST));
      const cases = work.cases.filter((one) => numbers.has(one.id)).map((one): CaseAgain => {
        const tried = single && ids.includes(one.id) ? single : null;
        return { number: one.id, text: one.text, note: tried?.note ?? null, now: tried?.note === null ? null : resultNow(one) };
      });
      const request = job && await this.calls.cases(this.rootPath, job, { kind: 'again', cases });
      if (signal.aborted) return;
      if (!request) return this.finish(id, true);
      if (request.kind === 'failed') return this.finish(id, true, request.failure);
      const done = new Set<number>();
      const end = await this.answer(request.value, runtimeId, signal, (answer) => this.takeAnswer(id, answer, done), (megabytes) => this.downloading(id, megabytes));
      if (signal.aborted) return;
      if (end.outcome === 'failed') return this.finish(id, true);
    }
    this.finish(id, false);
  }

  private askedJob(id: string): AskedJob | null {
    const work = this.work(id);
    if (!work) return null;
    return work.jobPath === null ? { kind: 'new', name: work.name, sentence: work.sentence } : { kind: 'kept', jobPath: work.jobPath };
  }

  stop(id: string): void {
    this.stopRun(id);
    this.update(id, (work) => ({ ...work, run: null, failed: false, cases: work.cases.map((one) => ({ ...one, redoing: false })) }));
  }

  /** What the last run left undone. */
  goOn(id: string): Promise<void> {
    return this.redo(id, []);
  }

  redoOne(id: string, caseId: number, note: string | null): Promise<void> {
    this.update(id, (work) => closed({ ...work, cases: work.cases.map((one) => (one.id === caseId ? { ...one, was: null } : one)) }));
    return this.redo(id, [caseId], { note: note?.trim() || null });
  }

  /** Does what stands in the field, in place of the cases on screen. */
  async doField(id: string): Promise<void> {
    const work = this.work(id);
    const job = this.askedJob(id);
    if (!work || !job || !this.runtimeId || !work.field.trim()) return;
    const texts: string[] = [];
    // Rust cuts and masks the text, a request's worth at a time.
    for (let rest = work.field; rest.trim();) {
      const reply = await this.calls.cases(this.rootPath, job, { kind: 'pasted', text: rest });
      if (reply.kind === 'failed') {
        this.update(id, (now) => ({ ...now, failed: true, refusal: reply.failure }));
        return;
      }
      if (reply.value.cases.length === 0) break;
      texts.push(...reply.value.cases.map(({ text }) => text));
      rest = reply.value.rest;
    }
    if (texts.length === 0 || this.work(id)?.field !== work.field) return;
    this.stopRun(id);
    this.update(id, (now) => {
      const last = now.cases.at(-1)?.id ?? 0;
      return {
        ...now, madeUp: false, asked: null, panel: null, left: [], failed: false, field: '', fieldOpen: false, rulesOpen: false,
        cases: texts.map((text, at) => newCase(last + at + 1, text)),
      };
    });
    await this.redo(id, this.work(id)?.cases.map((one) => one.id) ?? []);
  }

  /* ---------- what a person settles ---------- */

  /**
   * Keeps what a person said in the job's file and does the cases it touches again. `null` when it was
   * said of a job nothing is kept of and only its sentence changed. Rejects when nothing was kept.
   */
  async keep(id: string, said: ToKeep, decidedBy: string): Promise<KeptWrite | null> {
    const work = this.work(id);
    if (!work || (said.kind === 'sentence' && work.jobPath !== null)) return null;
    if (said.kind === 'correct' && work.jobPath === null) {
      this.update(id, (now) => closed({ ...now, sentence: said.words, cases: now.cases.map(underNewSentence) }));
      void this.redo(id, work.cases.map((one) => one.id));
      return null;
    }
    const { asked } = work;
    if (said.kind === 'answer' && !asked) return null;
    const signed = readTaughtJobPreference(this.rootPath).signs;
    const answer = saidWords(work, said);
    const kept = await this.calls.keep(this.rootPath, {
      job: jobToKeep(work, said, answer),
      decidedBy,
      typedBy: signed ?? decidedBy,
    });
    if (!kept) return null;
    if (signed === null) keepSignature(this.rootPath, decidedBy);
    noteJobUsed(this.rootPath, kept.jobPath);
    const rules = await this.calls.job(this.rootPath, kept.jobPath);

    let again: readonly number[] = said.kind === 'sentence' ? [] : work.cases.map((one) => one.id);
    this.update(id, (now) => {
      const next: JobWork = { ...now, drafts: without(now.drafts, WHO), jobPath: kept.jobPath, name: kept.name, rules: rules.kind === 'ok' ? rules.value : now.rules };
      if (said.kind === 'sentence') return next;
      if (said.kind === 'answer' && asked) {
        const answered = withAnswer(next, asked.key, said.settled);
        again = answered.again;
        return answered.work;
      }
      const clean = closed({ ...next, cases: next.cases.map((one) => ({ ...one, was: null })) });
      if (said.kind !== 'correct') return clean;
      const key = blankKey(said.rule.about);
      return clean.settled[key] === undefined ? clean : { ...clean, settled: { ...clean.settled, [key]: said.settled } };
    });
    if (again.length > 0) void this.redo(id, again);
    return {
      workId: id,
      receipt: kept.receipt,
      words: said.kind === 'sentence' ? work.sentence : said.words,
      madeFile: work.jobPath === null,
      before: said.kind === 'sentence' ? null : { cases: work.cases, settled: work.settled, left: work.left },
    };
  }

  /** Takes a kept answer back: every result stands as before it, and a case put in since is done again. */
  async undo(write: KeptWrite): Promise<void> {
    await this.calls.undo(this.rootPath, write.receipt);
    const { before } = write;
    if (before) this.stop(write.workId);
    this.update(write.workId, (work) => {
      const back = write.madeFile ? { ...work, jobPath: null, rules: null } : work;
      return before ? asBefore(back, before) : back;
    });
    await this.reread();
    const work = this.work(write.workId);
    if (!work) return;
    if (work.id !== this.state.open) await this.readRules(work.id);
    if (!before) return;
    const since = work.cases.filter((one) => !before.cases.some((stood) => stood.id === one.id));
    if (since.length > 0 || work.left.length > 0) void this.redo(work.id, since.map((one) => one.id));
  }
}

/** A case's result as its next one starts from it; `null` before the first. */
const resultNow = ({ result }: TaughtCase): CaseAgain['now'] =>
  result && { text: result.text, questions: result.questions.map(({ about, question }) => ({ about, question })), rules: [...result.rules] };

/** The job's sentence is rule 1 before and after it is written anew, so a result says it was not made under it. */
const underNewSentence = (one: TaughtCase): TaughtCase =>
  ({ ...one, was: null, result: one.result && { ...one.result, rules: one.result.rules.filter((rule) => rule !== 1) } });

/** The panel over the question gone, with what was typed in it. */
function closed(work: JobWork): JobWork {
  return work.panel === null ? work : withQuestion({ ...work, panel: null, drafts: without(work.drafts, draftKey(work.panel)) });
}

function jobToKeep(work: JobWork, said: ToKeep, answer: SaidWords | null): JobAnswerToKeep['job'] {
  if (work.jobPath === null) return { kind: 'new', name: work.name, sentence: work.sentence, answer };
  if (said.kind === 'correct') return { kind: 'correction', jobPath: work.jobPath, replaces: said.rule.number, words: said.words };
  if (!answer) throw new Error('nothing to keep');
  return { kind: 'kept', jobPath: work.jobPath, answer };
}

/** What is said of the job as a new rule; `null` for its sentence alone and for a correction. A wrong result is
 * about a label, never its case: a case is not written to the folder. */
function saidWords(work: JobWork, said: ToKeep): SaidWords | null {
  switch (said.kind) {
    case 'answer': return work.asked && { about: work.asked.about, question: work.asked.question, words: said.words };
    case 'correct':
    case 'sentence': return null;
    case 'wrong': return { about: said.about, question: null, words: said.words };
  }
}
