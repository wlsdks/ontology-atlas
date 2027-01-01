import type { QuietTurnEnd, QuietTurnReports, QuietTurnRequest } from '@/features/agent-talk';
import type { AskedJob, CaseAgain, JobAnswer, JobEntry, JobList, LinkedWork } from '@/shared/contract/organization';
import type {
  firstJobRequest, jobCasesRequest, JobAnswerToKeep, jobLinked, jobRenamed, KeptJobAnswer, readJobAnswer, SaidWords, taughtJob, taughtJobs,
} from '@/shared/lib/organization/taught-jobs';
import type { WorkToTeach } from '@/shared/lib/organization/work-to-teach';
import { takeJobRequest } from '@/shared/lib/organization/job-request';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { holdPage } from '@/shared/lib/desktop-shell/closed-window';
import { holdWords } from '@/shared/lib/navigation/kept-words';
import { composedPath, forgetJob, keepSignature, noteJobSplit, noteJobUsed, readTaughtJobPreference } from '@/shared/lib/preferences/taught-job-preference';
import type { HandReceipt } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { settled, underName } from './job-talk';
import {
  asBefore, draftKey, isCopied, isTouched, latestCases, MADE_UP_CASES, newCase, newWork, openedCase, sentenceOf, unsettledBy, withAnswer, withAskedAgain, withDecider, withOneOpen, without, withoutDraft, withResult,
  type BeforeKeep, type Declined, type JobWork, type NoAnswer, type Settled, type TaughtCase, type Touch, type WorkRun,
} from './job-work';
import { blankKey } from './result-text';
import { underNumbers, underRules } from './rule-numbers';

/** The most cases one request takes, as Rust has it. */
const CASES_PER_REQUEST = 24;
/** What one request brought so far. */
interface Batch {
  done: Set<number>;
  /** Cases whose line Rust did not take: an earlier result stays. */
  refused: Set<number>;
  /** How much had been said of the job when it was sent. */
  said: number;
}

/** What a first run is told of besides its cases. */
interface MakingUp {
  /** Its job; `null` until its first answer begins one. */
  id: string | null;
  signal: AbortSignal;
  /** The first answer came, and the agent calls the job `name`: the job its cases go to. */
  opens: (name: string) => string;
  /** It ends with no case. */
  over: (trouble: JobTrouble) => void;
}

const newRun = (startedAt: number, cases: readonly number[], queue: readonly number[] = []): WorkRun => ({ startedAt, caseAt: startedAt, downloadedMb: null, cases, queue });

const makingUp = (now: number) => newRun(now, Array.from({ length: MADE_UP_CASES }, (_, at) => at + 1));

/** The most of a program's own lines kept with a failed run: the last ones say why it ended. */
const LINES_KEPT = 40;

/** The calls that leave the page, so a test can stand in for them. */
export interface TeachCalls {
  jobs: typeof taughtJobs;
  job: typeof taughtJob;
  first: typeof firstJobRequest;
  cases: typeof jobCasesRequest;
  read: typeof readJobAnswer;
  /** `day` is when it was said; today, unless a file is written again. */
  keep: (rootPath: string, answer: JobAnswerToKeep, day?: string) => Promise<KeptJobAnswer | null>;
  undo: (rootPath: string, receipt: HandReceipt) => Promise<void>;
  renamed: typeof jobRenamed;
  linked: typeof jobLinked;
  turn: (request: QuietTurnRequest, reports: QuietTurnReports, signal: AbortSignal) => Promise<void>;
  now: () => number;
}

/** Why the job of the first screen was not begun. It stands until its text changes. */
export type JobTrouble = Declined | { kind: 'failed'; refusal: unknown; noAnswer: NoAnswer | null };

export interface FirstScreen {
  text: string;
  run: JobWork['run'];
  trouble: JobTrouble | null;
  /** The work of the folder its text began from, which the job will name. */
  work: WorkToTeach | null;
  /** A work brought while other words stood here, which are kept. */
  offered: WorkToTeach | null;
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
  /** The person's own name as typed, while none signs in this folder yet. */
  who: string;
}

/** What a kept answer changed, for its Undo. */
export interface KeptWrite {
  workId: string;
  receipt: HandReceipt;
  /** The keep made the job's file, so its Undo leaves the job with nothing kept. */
  madeFile: boolean;
  /** The results before it; `null` for a keep that changes none. */
  before: BeforeKeep | null;
  /** The number of the rule it wrote. */
  rule: number;
  /** The job's sentence before it. */
  sentence: string;
  /** The name it was the first to sign with; `null` when one signed already. */
  signed: string | null;
  /** What was typed, the panel it was typed in, and who decided it when somebody else did. */
  typed: { key: string; words: string; decider: string | null } | null;
}

/** A job's new name, for its Undo. */
export interface JobRename {
  workId: string;
  from: string;
  to: string;
  /** Its file's text before and after; `null` for a job with no file. */
  file: { path: string; before: string; after: string } | null;
}

/** The work a job is now, for its Undo. */
export interface JobLink {
  workId: string;
  link: { from: LinkedWork | null; to: LinkedWork | null };
  file: { path: string; before: string; after: string };
}

/** A job taken out of the list, as it stood, for its Undo. */
export interface JobRemoval {
  work: JobWork;
  /** Its place in the list. */
  at: number;
}

/** One place for each job, by its name, so a tab is found where it was. One with nothing kept yet comes first. */
const inPlace = (works: readonly JobWork[]): JobWork[] =>
  [...works].sort((a, b) => Number(a.jobPath !== null) - Number(b.jobPath !== null) || compareText(a.name, b.name));

/** Another job of the list has the name. */
export class JobNameTaken extends Error {}

/** What a person keeps, and what it is said about. */
export type ToKeep =
  | { kind: 'answer'; words: string; settled: Settled; typed: string }
  | { kind: 'wrong'; caseId: number; about: string; words: string }
  /** A rule no case asked for. */
  | { kind: 'add'; about: string; words: string }
  | { kind: 'correct'; rule: JobEntry; words: string; settled: Settled; typed: string }
  | { kind: 'sentence' };

/** Whose word an answer is, and who typed it here. */
export interface SaidBy {
  decidedBy: string;
  typedBy: string;
}

export const NO_FIRST: FirstScreen = { text: '', run: null, trouble: null, work: null, offered: null };

/** Whether the first screen holds words of the person's own, not only those a work brought. */
const holdsOwnWords = ({ text, work }: FirstScreen) => text.trim() !== '' && text.trim() !== work?.text.trim();

/**
 * The jobs of one folder and the work on them, held in memory until the app quits: leaving the page
 * and coming back shows the same work, and a running turn goes on. Each job has at most one run.
 * `leave` stops them all, when another folder opens; what they had left waits for the return.
 */
export class TeachFolder {
  readonly rootPath: string;
  private runtimeId: string | null = null;
  private readonly calls: TeachCalls;
  private state: TeachState = { works: null, unread: false, notRead: [], open: null, adding: false, first: NO_FIRST, who: '' };
  private readonly listeners = new Set<() => void>();
  /** The controller of each job's run; the first screen's under `null`. */
  private readonly running = new Map<string | null, AbortController>();
  /** What a person said that is on its way into a job's file. */
  private readonly keeping = new Map<string, Promise<unknown>>();
  /** What was kept of each job since the page began, for a result that was on its way then. */
  private readonly touches = new Map<string, Touch[]>();
  /** The visit whose work was brought last: coming back to it brings nothing again. */
  private broughtBy: string | null = null;
  private ids = 0;
  private listing = 0;
  /** The path of the job another screen asked for, until the list that holds it is read. */
  private asked: string | null = null;

  constructor(rootPath: string, calls: TeachCalls) {
    this.rootPath = rootPath;
    this.calls = calls;
  }

  /** The program a run is handed to; the page keeps it up to date. */
  handTo(runtimeId: string | null): void {
    this.runtimeId = runtimeId;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  readonly get = (): TeachState => this.state;

  /** Another folder opens. Nothing starts here until a page hands a program over again, also not from a keep still on its way. */
  leave(): void {
    this.handTo(null);
    for (const id of [...this.running.keys()]) {
      if (id === null) this.stopFirst();
      else this.stop(id);
    }
  }

  private set(change: Partial<TeachState>): void {
    this.state = { ...this.state, ...change };
    const works = this.state.works ?? [];
    holdWords(`teach:${this.rootPath}`, holdsOwnWords(this.state.first) || works.some(holdsTyped));
    holdPage(`teach:${this.rootPath}`, this.state.first.run !== null || works.some(holdsRunOrResult));
    for (const listener of [...this.listeners]) listener();
  }

  work(id: string): JobWork | null {
    return this.state.works?.find((work) => work.id === id) ?? null;
  }

  update(id: string, change: (work: JobWork) => JobWork): void {
    const { works } = this.state;
    if (!works) return;
    this.set({ works: works.map((work) => {
      if (work.id !== id) return work;
      const next = change(work);
      // Typing alone moves nothing, also not when the words are taken out again.
      const isMoved = next.cases !== work.cases || next.settled !== work.settled || next.rules !== work.rules || next.opened !== work.opened || next.asked !== work.asked;
      return isMoved ? withOneOpen(next) : next;
    }) });
  }

  private nextId(): string {
    this.ids += 1;
    return `job-${this.ids}`;
  }

  /* ---------- the jobs of the folder ---------- */

  /** The page opened: a job begun here since takes its place among the names, and one asked for elsewhere opens. */
  async arrive(): Promise<void> {
    this.asked = takeJobRequest(this.rootPath) ?? this.asked;
    // Before the list is read again, so the job left open last is not seen first.
    this.openAsked();
    if (this.state.works !== null) this.set({ works: inPlace(this.state.works) });
    await this.reread();
  }

  /** Opens the job asked for if the list holds it. */
  private openAsked(): void {
    const path = this.asked === null ? null : composedPath(this.asked);
    const work = path && this.state.works?.find(({ jobPath }) => jobPath !== null && composedPath(jobPath) === path);
    if (!work) return;
    this.asked = null;
    void this.open(work.id);
  }

  private lastUsed(works: readonly JobWork[]): JobWork | undefined {
    const { used } = readTaughtJobPreference(this.rootPath);
    const at = new Map(works.flatMap((work) => (work.jobPath === null ? [] : [[composedPath(work.jobPath), work]])));
    return used.map((path) => at.get(path)).find((work) => work !== undefined) ?? works[0];
  }

  /** Reads the jobs, again after a change of the folder, and the open one's rules; the first list opens the job used last. `isOwn` after a change this page made and carried out. */
  async reread(isOwn = false): Promise<void> {
    this.listing += 1;
    const listing = this.listing;
    const reply = await this.calls.jobs(this.rootPath);
    if (listing !== this.listing) return;
    if (reply.kind === 'failed') {
      this.set({ unread: this.state.works === null });
      return;
    }
    const isFirstList = this.state.works === null;
    this.takeList(reply.value);
    if (isFirstList) this.set({ works: inPlace(this.state.works ?? []) });
    this.openAsked();
    // A job this list lacks is gone: nothing opens it later.
    this.asked = null;
    if (isFirstList) {
      const works = this.state.works ?? [];
      const last = this.lastUsed(works);
      if (last && this.state.open === null) {
        if (!this.state.first.text) return this.open(last.id);
        // What stands on the first screen stays in front, with the job behind it to go back to.
        this.set({ open: last.id, adding: true });
      }
    }
    const open = this.state.open === null ? null : this.work(this.state.open);
    if (open?.jobPath) await this.readRules(open.id, isOwn);
  }

  private takeList(list: JobList): void {
    const known = new Map((this.state.works ?? []).flatMap((work) => (work.jobPath === null ? [] : [[composedPath(work.jobPath), work]])));
    const listed = new Map(list.jobs.map((job) => [composedPath(job.jobPath), job]));
    const problems = new Map(list.notRead.map(({ jobPath, reason }) => [composedPath(jobPath), reason]));
    const { split } = readTaughtJobPreference(this.rootPath);
    const kept = (this.state.works ?? []).flatMap((work) => {
      if (work.jobPath === null) return [work];
      const path = composedPath(work.jobPath);
      const job = listed.get(path);
      if (job) return [work.name === job.name && work.file === 'there' && isSameWork(work.work, job.work) ? work : { ...work, name: job.name, file: 'there' as const, work: job.work }];
      // Its file went or cannot be read: whatever a person has in front of them stays.
      if (work.id !== this.state.open && !holdsWork(work)) return [];
      return [{ ...work, file: problems.has(path) ? 'unreadable' as const : 'gone' as const, problem: problems.get(path) }];
    });
    const found = [...list.jobs]
      .filter((job) => !known.has(composedPath(job.jobPath)))
      .map((job) => ({ ...newWork(this.nextId(), job.name, job.jobPath, split.includes(composedPath(job.jobPath))), work: job.work }));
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

  /** The job `id` has its file from now on. A list read since the file was written made another job of it, which goes. */
  private holdFile(id: string, jobPath: string): void {
    const path = composedPath(jobPath);
    const works = (this.state.works ?? [])
      .filter((work) => work.id === id || work.jobPath === null || composedPath(work.jobPath) !== path)
      .map((work): JobWork => (work.id === id ? { ...work, jobPath, file: 'there' } : work));
    const { open } = this.state;
    this.set({ works, open: works.some((work) => work.id === open) ? open : id });
  }

  private async readRules(id: string, isOwn = false): Promise<void> {
    const path = this.work(id)?.jobPath;
    if (!path) return;
    const reply = await this.calls.job(this.rootPath, path);
    const work = this.work(id);
    if (reply.kind === 'failed' || work?.jobPath !== path) return;
    const { work: next, touches } = underRules(isOwn ? { ...work, rules: null } : work, reply.value);
    this.touches.set(id, [...(this.touches.get(id) ?? []), ...touches]);
    this.update(id, () => next);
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

  /** Back from the first screen to the job behind it; what was typed there stays, and what a work brought goes. */
  leaveAdding(): void {
    if (this.state.open === null) return;
    const { first } = this.state;
    this.set({ adding: false, first: first.run || holdsOwnWords(first) ? { ...first, offered: null } : NO_FIRST });
  }

  typeName = (who: string): void => {
    this.set({ who });
  };

  /* ---------- its name, and taking it away ---------- */

  /**
   * What a new name changes: the job's name, and the text its file gets. Nothing is changed yet, and
   * `null` when it has that name. Throws `JobNameTaken`, or Rust's refusal of the name.
   */
  async askRename(id: string, typed: string): Promise<JobRename | null> {
    const work = this.work(id);
    const name = typed.trim();
    if (!work || !name || name === work.name) return null;
    // Rust knows the jobs with a file; the others are the page's.
    if ((this.state.works ?? []).some((other) => other.id !== id && folded(other.name) === folded(name))) throw new JobNameTaken();
    if (!hasFile(work)) return { workId: id, from: work.name, to: name, file: null };
    const reply = await this.calls.renamed(this.rootPath, work.jobPath, name);
    if (reply.kind === 'failed') throw reply.failure.code === 'job-name-taken' ? new JobNameTaken() : reply.failure;
    const { before, after } = reply.value;
    return before === after ? null : { workId: id, from: work.name, to: reply.value.name, file: { path: work.jobPath, before, after } };
  }

  /** The job is called `name` now, in its file too when it has one. */
  callIt(id: string, name: string): void {
    this.listing += 1;
    this.update(id, (work) => ({ ...work, name, talk: underName(work.talk) }));
  }

  /** What naming `work` as the job's, or none, changes in its file. Nothing is changed yet, and `null` for a job with no file. */
  async askLink(id: string, work: LinkedWork | null): Promise<JobLink | null> {
    const job = this.work(id);
    if (!job || !hasFile(job)) return null;
    const reply = await this.calls.linked(this.rootPath, job.jobPath, work?.path ?? null);
    if (reply.kind === 'failed') throw reply.failure;
    return { workId: id, link: { from: job.work, to: work }, file: { path: job.jobPath, ...reply.value } };
  }

  /** The job's file names `work` now. */
  tie(id: string, work: LinkedWork | null): void {
    this.listing += 1;
    this.update(id, (job) => ({ ...job, work }));
  }

  /** The job and its place in the list, as they stand. */
  standing(id: string): JobRemoval | null {
    const works = this.state.works ?? [];
    const at = works.findIndex((work) => work.id === id);
    return works[at] ? { work: works[at], at } : null;
  }

  /**
   * Takes the job out of the list, once its file is gone, and opens the one after it, else the one
   * before; with none left the first screen stands. What it was doing stops and waits with it.
   */
  takeOut(id: string): JobRemoval | null {
    this.stop(id);
    const taken = this.standing(id);
    if (!taken) return null;
    const { work, at } = taken;
    // A list on its way was read while the file stood.
    this.listing += 1;
    const others = this.state.works!.filter((other) => other.id !== id);
    const next = others[at] ?? others[at - 1] ?? null;
    const isOpen = this.state.open === id;
    this.set({ works: others, open: isOpen ? next?.id ?? null : this.state.open });
    if (work.jobPath) forgetJob(this.rootPath, work.jobPath);
    if (isOpen && next) void this.open(next.id);
    return taken;
  }

  /** Puts a job back as it stood, once its file stands again, and opens it. What it was doing waits for a press. */
  async putBack({ work, at }: JobRemoval): Promise<void> {
    // A list read since the file came back made another job of it.
    const path = work.jobPath && composedPath(work.jobPath);
    const works = (this.state.works ?? []).filter((other) => other.id !== work.id && (!path || !other.jobPath || composedPath(other.jobPath) !== path));
    // Its turn was stopped with it, and nobody was there to be told.
    works.splice(at, 0, work.talk ? { ...work, talk: settled(work.talk) } : work);
    this.set({ works, open: work.id, adding: false });
    if (work.jobPath) {
      noteJobUsed(this.rootPath, work.jobPath);
      if (work.split) noteJobSplit(this.rootPath, work.jobPath, true);
    }
    await this.reread(true);
  }

  /* ---------- the first screen ---------- */

  /** Types on the first screen; an emptied field is about no work any more. */
  typeFirst(text: string): void {
    const { first } = this.state;
    this.set({ first: text.trim() ? { ...first, text, trouble: null } : { ...NO_FIRST, text } });
  }

  /** The visit `entry` brings a work: it fills an empty first screen, and is offered beside words that stand there. */
  bringWork(entry: string, work: WorkToTeach): void {
    if (this.broughtBy === entry) return;
    this.broughtBy = entry;
    const { first } = this.state;
    this.set({ adding: true, first: first.run || holdsOwnWords(first) ? { ...first, offered: work } : { ...NO_FIRST, text: work.text, work } });
  }

  /** The offered work in place of the words that stand here. Answers the screen as it stood, or `null` when nothing changed. */
  fillWithOffered(): FirstScreen | null {
    const { first } = this.state;
    if (!first.offered || first.run) return null;
    this.set({ first: { ...NO_FIRST, text: first.offered.text, work: first.offered } });
    return first;
  }

  /**
   * Puts the first screen back as it stood before a work took the place of its words, and shows it. A
   * run begun since stops. Answers the screen it replaced when that held words of the person's own.
   */
  putFirstBack(before: FirstScreen): FirstScreen | null {
    if (this.state.first.run) this.stopFirst();
    const { first } = this.state;
    this.set({ adding: true, first: before });
    return holdsOwnWords(first) ? first : null;
  }

  /** A job that was there already is the work brought here: its words go, and a person's own stay, about no work. */
  letWorkGo(): void {
    const { first } = this.state;
    this.set({ first: holdsOwnWords(first) ? { ...first, work: null, offered: null } : NO_FIRST });
  }

  /** Hands the sentence over. The first result opens the job; until then the first screen stays. */
  async begin(): Promise<void> {
    const sentence = this.state.first.text.trim();
    const runtimeId = this.runtimeId;
    if (!sentence || !runtimeId || this.state.first.run) return;
    const controller = this.start(null);
    this.set({ first: { ...this.state.first, trouble: null, run: makingUp(this.calls.now()) } });
    await this.makeUp(sentence, runtimeId, {
      id: null,
      signal: controller.signal,
      over: (trouble) => {
        this.stopRun(null);
        this.set({ first: { ...this.state.first, run: null, trouble } });
      },
      opens: (name) => {
        const id = this.nextId();
        const { run, work: from } = this.state.first;
        this.running.delete(null);
        this.running.set(id, controller);
        const work: JobWork = { ...newWork(id, this.freeName(name), null), sentence, madeUp: true, run, work: from && { path: from.path, title: from.title } };
        // A job the person went back to meanwhile stays open.
        const isShown = this.state.adding || this.state.open === null;
        this.set({ works: [work, ...(this.state.works ?? [])], open: isShown ? id : this.state.open, adding: false, first: NO_FIRST });
        return id;
      },
    });
  }

  /** Finds what the agent does not know of a job that has no case yet, by the job's own sentence. */
  async find(id: string): Promise<void> {
    const work = this.work(id);
    const { runtimeId } = this;
    if (!work || !runtimeId || work.run || work.cases.length > 0) return;
    const sentence = sentenceOf(work);
    const { signal } = this.start(id);
    this.update(id, (now) => ({ ...now, madeUp: true, failed: false, declined: null, run: makingUp(this.calls.now()) }));
    // A file written by hand may have no sentence, and then the job's name is what was said of it.
    await this.makeUp(sentence || work.name, runtimeId, {
      id,
      signal,
      over: (trouble) => {
        this.stop(id);
        this.update(id, (now) => (trouble.kind === 'failed'
          ? { ...now, failed: true, refusal: trouble.refusal, noAnswer: trouble.noAnswer }
          : { ...now, declined: { sentence, why: trouble } }));
      },
      opens: () => {
        // Words typed meanwhile stay under the person's hands: their field moves over the list.
        this.update(id, (now) => ({ ...now, fieldOpen: now.field.trim() !== '' }));
        return id;
      },
    });
  }

  /** The first run of a job: the agent makes cases up for `sentence` and does them. */
  private async makeUp(sentence: string, runtimeId: string, { id: known, signal, opens, over }: MakingUp): Promise<void> {
    const request = await this.calls.first(this.rootPath, sentence);
    if (signal.aborted) return;
    if (request.kind === 'failed') return over({ kind: 'failed', refusal: request.failure, noAnswer: null });

    let id = known;
    let isOpen = false;
    const batch: Batch = { done: new Set(), refused: new Set(), said: (id !== null && this.touches.get(id)?.length) || 0 };
    const { end, noAnswer } = await this.answer(request.value, runtimeId, signal, (answer) => {
      const { job } = answer;
      if (job?.stop) return over({ kind: 'refused', stop: job.stop });
      if (job?.needs) return over({ kind: 'needs', thing: job.needs });
      if (!job || answer.cases.length === 0) return undefined;
      if (!isOpen) id = opens(job.name);
      isOpen = true;
      this.takeAnswer(id!, answer, batch);
      return undefined;
    }, (megabytes) => this.downloading(id, megabytes));
    if (signal.aborted) return;
    if (id === null || !isOpen) return over({ kind: 'failed', refusal: null, noAnswer });
    if (end.outcome === 'failed') return this.finish(id, true, null, noAnswer);
    await this.workOff(id, signal, noAnswer);
  }

  /** `name`, numbered as Rust numbers a second job of one name when it is kept. */
  private freeName(name: string): string {
    const used = new Set((this.state.works ?? []).map((work) => folded(work.name)));
    let free = name;
    for (let number = 2; used.has(folded(free)); number += 1) free = `${name} ${number}`;
    return free;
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
  ): Promise<{ end: QuietTurnEnd; noAnswer: NoAnswer }> {
    const lines: string[] = [];
    const own: string[] = [];
    let read = 0;
    let reading = Promise.resolve();
    const end = await new Promise<QuietTurnEnd>((resolve) => {
      void this.calls.turn({ runtimeId, folder: this.rootPath, prompt }, {
        onDownload: (megabytes) => {
          if (!signal.aborted) onDownload(megabytes);
        },
        onAnswering: () => undefined,
        onDiagnostic: (line) => own.push(line),
        onLine: (line) => {
          lines.push(line);
          // Every line of an answer is a JSON object.
          if (line.trim() && !line.trimStart().startsWith('{')) own.push(line);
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
    return { end, noAnswer: { runtimeId, error: end.outcome === 'failed' ? end.error : '', lines: own.slice(-LINES_KEPT) } };
  }

  /**
   * Puts each case the batch did not bring yet in its place, and says why one is not shown. A result made
   * before something was kept that touches it takes its turn again.
   */
  private takeAnswer(id: string, answer: JobAnswer, batch: Batch): void {
    const since = (this.touches.get(id) ?? []).slice(batch.said);
    const stale: number[] = [];
    this.update(id, (work) => {
      let next = work;
      const before = batch.done.size + batch.refused.size;
      for (const result of answer.cases) {
        if (batch.done.has(result.number)) continue;
        batch.done.add(result.number);
        next = withResult(next, result.number, result, answer);
        const one = next.cases.find((other) => other.id === result.number)!;
        if (since.some((touch) => isTouched(one, touch))) stale.push(one.id);
      }
      // Its turn is still to come, whatever just arrived of it.
      next = { ...next, left: joined(next.left, next.run?.queue ?? []) };
      const refused = new Map(answer.refusedLines.flatMap(({ case: number, reason }) => (number === null || batch.done.has(number) ? [] : [[number, reason]])));
      batch.refused = new Set(refused.keys());
      if (next.run && batch.done.size + refused.size > before) next = { ...next, run: { ...next.run, caseAt: this.calls.now() } };
      if (refused.size === 0) return next;
      return { ...next, cases: next.cases.map((one) => (refused.has(one.id) ? { ...one, held: one.result ? null : refused.get(one.id)!, redoing: false } : one)) };
    });
    if (stale.length > 0) void this.redo(id, stale);
  }

  private finish(id: string, failed: boolean, refusal: unknown = null, noAnswer: NoAnswer | null = null): void {
    this.running.delete(id);
    this.update(id, (work) => {
      // A case whose answer is not shown has its own way to try again.
      const left = work.left.filter((number) => work.cases.find((one) => one.id === number)?.held === null);
      return { ...work, run: null, left, failed, refusal, noAnswer, cases: work.cases.map((one) => ({ ...one, redoing: false })) };
    });
  }

  /**
   * Does `ids` again, after what a run still going has to do: nothing on its way is lost. Each starts from
   * the result it has, so only what a new rule touches changes. `counted` are the cases a new run says
   * it is through.
   */
  private async redo(id: string, ids: readonly number[], counted = ids): Promise<void> {
    const work = this.work(id);
    const todo = work?.cases.flatMap(({ id: number }) => (ids.includes(number) ? [number] : [])) ?? [];
    if (!work || todo.length === 0) return;
    const left = joined(work.left, todo);
    if (!this.runtimeId) {
      this.update(id, (now) => ({ ...now, left, failed: false }));
      return;
    }
    if (work.run) {
      const { run } = work;
      // A case that waits already keeps its place.
      this.update(id, (now) => ({ ...now, left, run: { ...run, queue: [...new Set([...run.queue, ...todo])], cases: joined(run.cases, todo) } }));
      return;
    }
    const { signal } = this.start(id);
    this.update(id, (now) => ({ ...now, left, failed: false, run: newRun(this.calls.now(), counted, todo) }));
    await this.workOff(id, signal, null);
  }

  /** Does what waits in the job's run, a request's worth at a time, with what joins it meanwhile. */
  private async workOff(id: string, signal: AbortSignal, last: NoAnswer | null): Promise<void> {
    let noAnswer = last;
    let isMissing = false;
    for (;;) {
      const work = this.work(id);
      const { runtimeId } = this;
      if (!work?.run || !runtimeId) return this.finish(id, isMissing, null, noAnswer);
      const todo = new Set(work.run.queue.slice(0, CASES_PER_REQUEST));
      if (todo.size === 0) return this.finish(id, isMissing, null, noAnswer);
      const cases = work.cases.filter((one) => todo.has(one.id)).map((one): CaseAgain => {
        const { single } = one;
        // Without a note it is done from the start, since its result would only be copied.
        return { number: one.id, text: one.text, note: single?.note ?? null, now: single?.note === null ? null : resultNow(one) };
      });
      const batch: Batch = { done: new Set(), refused: new Set(), said: this.touches.get(id)?.length ?? 0 };
      this.update(id, (now) => ({
        ...now,
        run: now.run && { ...now.run, caseAt: this.calls.now(), queue: now.run.queue.slice(CASES_PER_REQUEST) },
        cases: now.cases.map((one) => ({ ...one, redoing: todo.has(one.id) })),
      }));
      const job = this.askedJob(id);
      const request = job && await this.calls.cases(this.rootPath, job, { kind: 'again', cases }, [...this.work(id)!.named]);
      if (signal.aborted) return;
      if (!request) return this.finish(id, true);
      if (request.kind === 'failed') return this.finish(id, true, request.failure);
      const { end, noAnswer: said } = await this.answer(request.value, runtimeId, signal, (answer) => this.takeAnswer(id, answer, batch), (megabytes) => this.downloading(id, megabytes));
      if (signal.aborted) return;
      noAnswer = said;
      if (end.outcome === 'failed') return this.finish(id, true, null, noAnswer);
      isMissing ||= cases.some(({ number }) => !batch.done.has(number) && !batch.refused.has(number));
    }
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

  /** What the last run left undone, counted on from where it stopped. */
  goOn(id: string): Promise<void> {
    const work = this.work(id);
    return this.redo(id, work?.left ?? [], work ? latestCases(work).map((one) => one.id) : []);
  }

  /** Does again a case whose answer is not in its result yet. */
  redoWaiting(id: string, caseId: number): Promise<void> {
    return this.redo(id, [caseId]);
  }

  redoOne(id: string, caseId: number, note: string | null): Promise<void> {
    const single = { note: note?.trim() || null };
    this.update(id, (work) => closed({ ...work, cases: work.cases.map((one) => (one.id === caseId ? { ...one, was: null, single } : one)) }));
    return this.redo(id, [caseId]);
  }

  /** Whether a text with blank lines is cut there, remembered for the job on this computer. */
  setSplit(id: string, split: boolean): void {
    this.update(id, (work) => ({ ...work, split }));
    const path = this.work(id)?.jobPath;
    if (path) noteJobSplit(this.rootPath, path, split);
  }

  /** Does what stands in the field, above the results of earlier presses; made-up cases make room for it. */
  async doField(id: string): Promise<void> {
    const work = this.work(id);
    const job = this.askedJob(id);
    if (!work || !job || !this.runtimeId || !work.field.trim()) return;
    const texts: string[] = [];
    // Rust masks the text, and cuts it when it is several cases, a request's worth at a time.
    for (let rest = work.field; rest.trim();) {
      const reply = await this.calls.cases(this.rootPath, job, work.split
        ? { kind: 'pasted', text: rest }
        : { kind: 'again', cases: [{ number: 1, text: rest, note: null }] }, [...work.named]);
      if (reply.kind === 'failed') {
        // What stands under the text now is about the text, so it ends a run that has found nothing yet.
        if (work.madeUp && this.work(id)?.cases.length === 0) this.stop(id);
        this.update(id, (now) => ({ ...now, madeUp: now.madeUp && now.cases.length > 0, failed: true, refusal: reply.failure, noAnswer: null }));
        return;
      }
      if (reply.value.cases.length === 0) break;
      texts.push(...reply.value.cases.map(({ text }) => text));
      rest = work.split ? reply.value.rest : '';
    }
    if (texts.length === 0 || this.work(id)?.field !== work.field) return;
    if (work.madeUp) this.stop(id);
    const last = Math.max(0, ...work.cases.map((one) => one.id));
    const press = Math.max(0, ...work.cases.map((one) => one.press)) + 1;
    const pasted = texts.map((text, at) => newCase(last + at + 1, text, press));
    this.update(id, (now) => {
      const earlier = now.madeUp ? [] : now.cases;
      const left = now.left.filter((number) => earlier.some((one) => one.id === number));
      return { ...now, madeUp: false, opened: pasted[0]!.id, asked: null, panel: null, left, field: '', fieldOpen: false, earlierOpen: false, cases: [...earlier, ...pasted] };
    });
    await this.redo(id, pasted.map((one) => one.id));
  }

  /* ---------- what a person settles ---------- */

  /**
   * Keeps what a person said in the job's file and does the cases it touches again. A file that went
   * is written again first. `null` when there was nothing to keep; rejects when nothing was kept.
   */
  keep(id: string, asSaid: ToKeep, by: SaidBy): Promise<KeptWrite | null> {
    const kept = this.keepNow(id, asSaid, by);
    this.keeping.set(id, kept);
    const over = () => {
      if (this.keeping.get(id) === kept) this.keeping.delete(id);
    };
    void kept.then(over, over);
    return kept;
  }

  /** Waits for what is being kept in the job's file: a removal beside it would leave the file, or lose its Undo. */
  async settled(id: string): Promise<void> {
    await Promise.allSettled([this.keeping.get(id)]);
  }

  private async keepNow(id: string, asSaid: ToKeep, by: SaidBy): Promise<KeptWrite | null> {
    const numbers = await this.writeAgain(id);
    const work = this.work(id);
    if (!work || (asSaid.kind === 'sentence' && work.jobPath !== null)) return null;
    const said = asSaid.kind === 'correct' ? { ...asSaid, rule: work.rules?.rules.find(({ number }) => number === numbers.get(asSaid.rule.number)) ?? asSaid.rule } : asSaid;
    const { asked } = work;
    if (said.kind === 'answer' && !asked) return null;
    const answer = saidWords(work, said);
    const home = openedCase(work);
    // Another answer to a question the last one did not settle takes that one's place.
    const replaced = said.kind === 'correct' ? said.rule : said.kind === 'answer' && home ? unsettledBy(work, home, asked!.key) : null;
    const kept = await this.calls.keep(this.rootPath, {
      job: jobToKeep(work, said, answer, replaced),
      ...by,
    });
    if (!kept) return null;
    this.holdFile(id, kept.jobPath);
    const isFirstName = readTaughtJobPreference(this.rootPath).signs === null;
    if (isFirstName) {
      keepSignature(this.rootPath, by.typedBy);
      this.typeName('');
    }
    noteJobUsed(this.rootPath, kept.jobPath);
    if (work.split) noteJobSplit(this.rootPath, kept.jobPath, true);
    const rules = await this.calls.job(this.rootPath, kept.jobPath);

    // The same words under another name change no result.
    const isResigned = said.kind !== 'sentence' && said.words === replaced?.words;
    const changesResults = said.kind !== 'sentence' && !isResigned;
    const isSentence = said.kind === 'correct' && said.rule.isJobSentence;
    const touch: Touch = {
      all: said.kind === 'wrong' || said.kind === 'add' || isSentence,
      blank: said.kind === 'answer' ? asked?.key : said.kind === 'correct' ? blankKey(said.rule.about) : null,
      rule: replaced?.number ?? null,
    };
    this.update(id, (now) => {
      const next: JobWork = {
        ...now,
        name: kept.name,
        sentence: work.jobPath === null && said.kind === 'correct' ? said.words : now.sentence,
        rules: rules.kind === 'ok' ? rules.value : now.rules,
        resigned: { ...without(now.resigned, String(kept.number)), ...(isResigned && replaced ? { [kept.number]: replaced.number } : {}) },
      };
      if (said.kind === 'sentence') return next;
      if (said.kind === 'answer' && asked) {
        return changesResults ? withAnswer(next, asked.key, said.settled) : withoutDraft(next, draftKey({ kind: 'ask', key: asked.key }));
      }
      if (!changesResults) return closed(next);
      const clean = closed({ ...next, cases: next.cases.map((one) => (work.jobPath === null && isSentence ? underNewSentence(one) : { ...one, was: null })) });
      if (said.kind !== 'correct' || said.rule.question === null) return clean;
      return { ...clean, settled: { ...clean.settled, [blankKey(said.rule.about)]: said.settled } };
    });
    if (changesResults) {
      this.touches.set(id, [...(this.touches.get(id) ?? []), touch]);
      const now = this.work(id);
      const again = now ? latestCases(now).filter((one) => isTouched(one, touch)) : [];
      // A result of an earlier press that was called wrong is offered its own redo.
      if (said.kind === 'wrong' && !again.some((one) => one.id === said.caseId)) this.update(id, (held) => ({ ...held, left: joined(held.left, [said.caseId]) }));
      void this.redo(id, again.map((one) => one.id));
    }
    return {
      workId: id,
      receipt: kept.receipt,
      madeFile: work.jobPath === null,
      before: changesResults ? { cases: work.cases, settled: work.settled, left: work.left } : null,
      rule: kept.number,
      sentence: work.sentence,
      signed: isFirstName ? by.typedBy : null,
      typed: typedWords(work, said, by),
    };
  }

  /**
   * Writes the file of a job whose file went, from the rules on the page: each with who decided it, who
   * typed it and its day. All of them or none. Answers each rule's number in the new file.
   */
  async writeAgain(id: string): Promise<ReadonlyMap<number, number>> {
    const numbers = new Map<number, number>();
    const work = this.work(id);
    if (work?.file !== 'gone') return numbers;
    const standing = work.rules?.rules ?? [];
    const first = standing.find((rule) => rule.isJobSentence);
    const name = readTaughtJobPreference(this.rootPath).signs ?? '';
    const receipts: HandReceipt[] = [];
    const write = async (job: JobAnswerToKeep['job'], rule: JobEntry | undefined) => {
      const kept = await this.calls.keep(this.rootPath, { job, decidedBy: rule?.decidedBy ?? name, typedBy: rule?.typedBy ?? name }, rule?.day);
      if (!kept) throw new Error('nothing was kept');
      receipts.push(kept.receipt);
      if (rule) numbers.set(rule.number, kept.number);
      return kept;
    };
    let kept: KeptJobAnswer;
    try {
      kept = await write({ kind: 'new', name: work.name, sentence: first?.words ?? (work.sentence || work.name), answer: null, work: work.work?.path ?? null }, first ?? standing[0]);
      const { jobPath } = kept;
      for (const rule of standing) {
        if (rule !== first) await write({ kind: 'kept', jobPath, answer: { about: rule.about, question: rule.question, words: rule.words } }, rule);
      }
    } catch (error) {
      for (const receipt of receipts.reverse()) await this.calls.undo(this.rootPath, receipt);
      throw error;
    }
    this.holdFile(id, kept.jobPath);
    noteJobUsed(this.rootPath, kept.jobPath);
    const rules = await this.calls.job(this.rootPath, kept.jobPath);
    this.update(id, (now) => underNumbers({ ...now, name: kept.name, rules: rules.kind === 'ok' ? rules.value : now.rules }, numbers));
    return numbers;
  }

  /**
   * Takes a kept answer back: every result stands as before it. What was not done yet goes on, and a case
   * put in since is done again when it rests on the rule that went.
   */
  async undo(write: KeptWrite): Promise<void> {
    await this.calls.undo(this.rootPath, write.receipt);
    const { before, signed } = write;
    // The name of an answer nobody gave signs nothing, unless it was chosen again since.
    if (signed !== null && readTaughtJobPreference(this.rootPath).signs === signed) {
      keepSignature(this.rootPath, null);
      this.typeName(signed);
    }
    const { run, left = [] } = this.work(write.workId) ?? {};
    const isGoing = run ? new Set(left) : null;
    if (before) this.stop(write.workId);
    this.update(write.workId, (work) => {
      const stands = write.rule === 1 ? work : withoutRule(work, write.rule);
      const kept: JobWork = write.madeFile ? { ...stands, jobPath: null, file: 'there', rules: null, sentence: write.sentence } : stands;
      const { typed } = write;
      // The words go back where they were typed, unless others stand there since.
      const back = typed && !kept.drafts[typed.key]?.trim() ? withDecider({ ...kept, drafts: { ...kept.drafts, [typed.key]: typed.words } }, typed.key, typed.decider) : kept;
      const stood = before ? asBefore(back, before) : back;
      return typed ? withAskedAgain(stood, typed.key) : stood;
    });
    await this.reread(true);
    const work = this.work(write.workId);
    if (!work) return;
    if (work.id !== this.state.open) await this.readRules(work.id, true);
    if (!before) return;
    const stood = new Set(before.cases.filter((one) => one.result !== null).map((one) => one.id));
    const again = work.cases.filter((one) => !stood.has(one.id) && (one.result === null ? isGoing?.has(one.id) : isTouched(one, { rule: write.rule })));
    void this.redo(work.id, again.map((one) => one.id));
  }
}

/** As Rust compares two names of jobs. */
const folded = (text: string) => text.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

const isSameWork = (one: LinkedWork | null, other: LinkedWork | null) => one?.path === other?.path && one?.title === other?.title;

/** Whether a change of the job is a change of a file. */
export const hasFile = (work: JobWork): work is JobWork & { jobPath: string } => work.jobPath !== null && work.file === 'there';

const joined = (ids: readonly number[], more: readonly number[]) => [...new Set([...ids, ...more])].sort((a, b) => a - b);

const isTyping = (work: JobWork) => work.field.trim() !== '' || Object.values(work.drafts).some((words) => words.trim() !== '');

/** Whether a job holds what leaving it out of the list would lose. */
const holdsWork = (work: JobWork) => work.cases.length > 0 || work.run !== null || isTyping(work) || (work.talk !== null && work.talk.state !== 'unsent');

/** Whether a job holds a person's words that are nowhere else yet: quitting asks about them. */
const holdsTyped = (work: JobWork) =>
  work.jobPath === null || isTyping(work) || work.cases.some((one) => Object.keys(one.filled).length > 0 && !isCopied(work, one));

/** Whether a turn is at work on it, or a result of a real case was not copied yet. */
const holdsRunOrResult = (work: JobWork) =>
  work.run !== null || (!work.madeUp && latestCases(work).some((one) => one.result !== null && !isCopied(work, one)));

/** Without what was typed about a rule taken back: the next rule kept takes its number. */
const withoutRule = (work: JobWork, rule: number): JobWork => ({
  ...withoutDraft(work, draftKey({ kind: 'correct', rule })),
  panel: work.panel?.kind === 'correct' && work.panel.rule === rule ? null : work.panel,
});

function typedWords(work: JobWork, said: ToKeep, by: SaidBy): KeptWrite['typed'] {
  const decider = by.decidedBy === by.typedBy ? null : by.decidedBy;
  switch (said.kind) {
    case 'answer': return work.asked && { key: draftKey({ kind: 'ask', key: work.asked.key }), words: said.typed, decider };
    case 'wrong': return { key: draftKey({ kind: 'wrong', caseId: said.caseId }), words: said.words, decider };
    case 'add': return { key: draftKey({ kind: 'add' }), words: said.words, decider };
    case 'correct': return { key: draftKey({ kind: 'correct', rule: said.rule.number }), words: said.typed, decider };
    case 'sentence': return null;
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
  return work.panel === null ? work : { ...withoutDraft(work, draftKey(work.panel)), panel: null };
}

function jobToKeep(work: JobWork, said: ToKeep, answer: SaidWords | null, replaced: JobEntry | null): JobAnswerToKeep['job'] {
  // A corrected sentence of a job nothing is kept of keeps the job, in the new words.
  if (work.jobPath === null) return { kind: 'new', name: work.name, sentence: said.kind === 'correct' ? said.words : work.sentence, answer, work: work.work?.path ?? null };
  if (replaced && said.kind !== 'sentence') return { kind: 'correction', jobPath: work.jobPath, replaces: replaced.number, replacedWords: replaced.words, words: said.words };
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
    case 'add':
    case 'wrong': return { about: said.about, question: null, words: said.words };
  }
}
