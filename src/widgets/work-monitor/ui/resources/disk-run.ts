import { useEffect, useSyncExternalStore } from 'react';

import type { Amount, BuildOutputRead, BuildOutputStep, WorktreeOnDisk } from '@/shared/contract/work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { clearBuildOutput, readBuildOutput, setBuildOutputRule, stopClearingBuildOutput, type DiskReads, type FolderTurn } from '@/shared/lib/work-status/tauri-build-output';

import type { OfferedDisk } from './disk-row';

/** While a figure is read or a clear goes on. */
const BUSY_ASK_MS = 1000;
const REST_ASK_MS = 60_000;

/** The disk of one repository as this page knows it. */
export interface DiskRun {
  root: string;
  isAnswered: boolean;
  /** The last answer that was no failure. */
  read: BuildOutputRead | null;
  /** What each worktree held when that was read last, through later readings that did not ask for it; `null` once a clear made it untrue. */
  worktrees: readonly WorktreeOnDisk[] | null;
  worktreesReadAtMs: number;
  /**
   * The clear this page pressed last. `sent`: no answer yet; `settled`: over, and not read since;
   * `told`: read since. A refused one never began, so the read does not tell of it. `isStopWanted`:
   * the person pressed Stop, which Rust may not have heard yet.
   */
  press: { step: BuildOutputStep; state: 'sent' | 'settled' | 'told'; isRefused: boolean; isStopWanted: boolean } | null;
  /** The clears this page saw end. */
  endings: number;
  /** How many of them a screen reader was told. */
  said: number;
  /** The last answer shows space that a clear freed. */
  hasFreed: boolean;
  /** The choice of the rule that was sent last could not be kept: what stood before stands. */
  isRuleRefused: boolean;
}

export const idleDisk = (root: string): DiskRun => ({ root, isAnswered: false, read: null, worktrees: null, worktreesReadAtMs: 0, press: null, endings: 0, said: 0, hasFreed: false, isRuleRefused: false });

/** The answer with the press Rust has not told of yet; `null` until there is a disk to draw. */
export function diskNow({ read, press }: DiskRun): OfferedDisk | null {
  if (read?.kind !== 'offered') return null;
  if (press !== null && press.state !== 'told' && (read.clearing === null || read.clearing.phase === 'clearing')) {
    return { ...read, clearing: { phase: press.isStopWanted ? 'stopping' : 'clearing', step: press.step } };
  }
  if (read.clearing !== null || press === null) return read;
  return press.isRefused ? { ...read, lastClear: { endedAt: '', ending: { kind: 'failed' }, isByRule: false } } : read;
}

/** Takes an answer to an ask that began after the last press settled; a failed one leaves what is known. */
export function withAnswer(run: DiskRun, read: BuildOutputRead | 'failed'): DiskRun {
  if (read === 'failed') return { ...run, isAnswered: true, hasFreed: false };
  const before = diskNow(run);
  const isClearing = read.kind === 'offered' && read.clearing !== null;
  const press = run.press === null || run.press.state === 'sent' ? run.press : { ...run.press, state: 'told' as const, isRefused: run.press.isRefused && !isClearing };
  const figure = read.kind === 'offered' ? read.figure : null;
  const worktrees = figure === null ? null : (figure.worktrees ?? run.worktrees);
  const worktreesReadAtMs = figure?.worktrees ? Date.parse(figure.readAt) : run.worktreesReadAtMs;
  const next: DiskRun = { ...run, isAnswered: true, read, worktrees, worktreesReadAtMs, press, hasFreed: false };
  const now = diskNow(next);
  if (before === null || now === null || before.clearing === null) return next;
  return { ...next, endings: run.endings + (now.clearing === null ? 1 : 0), hasFreed: now.freeBytes > before.freeBytes };
}

/** From the end of a clear until its figure is asked for, there is none and none is on its way. */
const needsFigure = ({ read }: DiskRun) => read?.kind === 'offered' && read.clearing === null && read.figure === null && !read.isMeasuring;

/** The last reading was of build output alone, as the panel asks for it. */
const needsWorktrees = ({ read }: DiskRun) => read?.kind === 'offered' && read.clearing === null && !read.isMeasuring && read.figure?.worktrees == null;

/** The rule was set and has not asked the disk yet. */
const awaitsRule = ({ read }: DiskRun) => read?.kind === 'offered' && read.rule != null && read.rule.keepsFree !== null && read.rule.checkedAt === null;

const isBusy = (run: DiskRun, wasClearing: boolean) =>
  awaitsRule(run) || run.press?.state === 'sent' || run.press?.state === 'settled' || (run.read?.kind === 'offered' && (run.read.isMeasuring || run.read.clearing !== null || (wasClearing && needsFigure(run))));

/** Kept beside the page: a clear goes on when the person looks at another tab, and what is known of it waits here. */
let run = idleDisk('');
const listeners = new Set<() => void>();
const set = (next: DiskRun) => {
  run = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const current = () => run;

/** Who shows the disk now, the bar and the panel over it at once among them, and what of it each shows. */
const watchers = new Set<{ reads: DiskReads }>();
const isWatched = () => watchers.size > 0;
const isWanted = (reads: DiskReads) => [...watchers].some((watcher) => watcher.reads === reads);
/** What the next ask reads: each figure once for whoever shows it. */
const lacking = (): DiskReads => {
  if (isWanted('worktrees') && needsWorktrees(run)) return 'worktrees';
  return isWanted('output') && needsFigure(run) ? 'output' : 'space';
};
const WORKTREES_STAND_MS = 5 * 60_000;
/** When something last changed what the worktrees hold. */
let changedAtMs = 0;
/** Every file of every worktree is not read again for a window that only comes back. */
const isWorktreesFresh = ({ worktrees, worktreesReadAtMs }: DiskRun) =>
  worktrees !== null && worktreesReadAtMs > changedAtMs && Date.now() - worktreesReadAtMs < WORKTREES_STAND_MS;
/** Only the last ask is taken: one that began before a press or its end would tell of the time before. */
let lastAsk = 0;
/** The ask whose answer `run` holds. */
let lastAnswer = 0;
let cancelNext: CancelDelay | null = null;

async function ask(reads: DiskReads): Promise<void> {
  const mine = ++lastAsk;
  cancelNext?.();
  const reply = await readBuildOutput(run.root, reads);
  if (mine !== lastAsk) return;
  const wasClearing = diskNow(run)?.clearing != null;
  lastAnswer = mine;
  set(withAnswer(run, reply.kind === 'ok' && reply.value !== null ? reply.value : 'failed'));
  cancelNext = pollAgain(() => void ask(lacking()), isBusy(run, wasClearing) || lacking() === 'worktrees' ? BUSY_ASK_MS : REST_ASK_MS);
}

function watch(root: string, reads: DiskReads) {
  if (run.root !== root) set(idleDisk(root));
  const watcher = { reads };
  watchers.add(watcher);
  void ask(reads === 'worktrees' && isWorktreesFresh(run) ? 'space' : reads);
  return () => {
    watchers.delete(watcher);
    // Whoever still shows it goes on from what is true now.
    if (isWatched()) return void ask('space');
    lastAsk += 1;
    cancelNext?.();
  };
}

/** What the worktrees hold changed: it is read again, at once where it shows and else as it is shown next. */
export function rereadWorktrees(): void {
  changedAtMs = Date.now();
  if (isWanted('worktrees')) void ask('worktrees');
}

/** The clear this page began last, beside `run`: it goes on when the page turns to another repository. */
let begun: { root: string; isOver: boolean } | null = null;

/** `began`: folders had their turn. `nothing`: none can go now. `stopped`: ended before the first. `refused`: none was cleared. `busy`: another clear goes on. */
type ClearCame = 'began' | 'nothing' | 'stopped' | 'refused' | 'busy';
const REFUSALS: Partial<Record<string, ClearCame>> = { 'build-output-nothing-to-clear': 'nothing', 'build-output-stopped': 'stopped' };

const cameOf = (reply: Awaited<ReturnType<typeof clearBuildOutput>>): ClearCame => (reply.kind === 'failed' ? (REFUSALS[reply.failure.code] ?? 'refused') : 'began');

/**
 * Clears one step of the repository shown, in the worktrees `on.worktreeIds` alone where they are named. A second press
 * while one is under way does nothing, nor one meant for `on.root` once another is shown.
 */
export async function pressClear(step: BuildOutputStep, on?: { root: string; worktreeIds: string[]; onTurn: (turn: FolderTurn) => void }): Promise<ClearCame> {
  const { root } = run;
  if (diskNow(run)?.clearing !== null || (on && on.root !== root)) return 'busy';
  const clear = { root, isOver: false };
  begun = clear;
  set({ ...run, press: { step, state: 'sent', isRefused: false, isStopWanted: false } });
  void ask('space');
  const reply = await clearBuildOutput(root, step, on?.worktreeIds, on?.onTurn);
  clear.isOver = true;
  const came = cameOf(reply);
  if (begun !== clear || run.root !== root || run.press === null) return came;
  // That nothing was left to clear is an answer, and the figure read again says it. After an answer that was
  // lost, folders may have gone: what the read tells of the clear stands.
  set({ ...run, press: { ...run.press, state: 'settled', isRefused: came === 'refused' } });
  if (isWatched()) void ask(reply.kind === 'failed' ? 'output' : 'space');
  return came;
}

/** Clears all build output that can go in a repository that is not shown, of which `run` tells nothing. */
export async function clearOther(path: string, onTurn: (turn: FolderTurn) => void): Promise<ClearCame> {
  const clear = { root: path, isOver: false };
  begun = clear;
  const reply = await clearBuildOutput(path, 'whole-profile', null, onTurn);
  clear.isOver = true;
  return cameOf(reply);
}

/** Until the disk shows what a clear in the repository at `path` freed, or does not answer. */
export async function otherOnceSettled(path: string): Promise<void> {
  for (;;) {
    const reply = await readBuildOutput(path, 'space');
    if (reply.kind !== 'ok' || reply.value?.kind !== 'offered' || reply.value.clearing === null) return;
    await new Promise<void>(next => { pollAgain(next, BUSY_ASK_MS); });
  }
}

/** What is free once no clear goes on and the disk was asked since; `null` where the page turned to another repository. */
export function freeOnceSettled(root: string): Promise<number | null> {
  const isTold = run.press === null || run.press.state === 'told';
  const since = isTold ? lastAsk + 1 : lastAsk;
  if (isTold && isWatched()) void ask('space');
  return new Promise(resolve => {
    const leave = subscribe(() => {
      const isHere = run.root === root;
      const isSettled = lastAnswer >= since && (run.press === null || run.press.state === 'told') && diskNow(run)?.clearing == null;
      if (isHere && !isSettled) return;
      leave();
      resolve(isHere ? (diskNow(run)?.freeBytes ?? null) : null);
    });
  });
}

/** Ends the clear after the folder that goes now. */
export async function pressStop(): Promise<void> {
  const clear = begun;
  if (clear === null || clear.isOver) await stopClearingBuildOutput();
  else {
    if (run.press !== null && clear.root === run.root) set({ ...run, press: { ...run.press, isStopWanted: true } });
    await stopOnceHeard(clear);
  }
  if (isWatched()) void ask('space');
}

/**
 * Rust hears a stop only from the first folder's turn; until then it looks through every worktree. So
 * the stop is kept, and sent once the read says that it clears, whatever screen is open by then.
 */
async function stopOnceHeard(clear: { root: string; isOver: boolean }): Promise<void> {
  while (!clear.isOver) {
    const reply = await readBuildOutput(clear.root, 'space');
    const isClearing = reply.kind === 'ok' && reply.value?.kind === 'offered' && reply.value.clearing !== null;
    if (isClearing && (await stopClearingBuildOutput()).kind === 'ok') return;
    await new Promise<void>(next => { pollAgain(next, BUSY_ASK_MS); });
  }
}

/** Has Atlas clear by itself under `amount`; `null` switches that off, and ends what it clears now. */
export async function pressRule(amount: Amount | null): Promise<void> {
  const { root } = run;
  const reply = await setBuildOutputRule(root, amount);
  if (run.root !== root) return;
  const isKept = reply.kind === 'ok' && reply.value.every(({ kind }) => kind === 'done');
  set({ ...run, isRuleRefused: !isKept });
  if (isWatched()) await ask('space');
}

/** The endings up to this one were told: none is told again when the tab is opened later. */
export function markSaid(endings: number): void {
  if (endings > run.said) set({ ...run, said: endings });
}

/**
 * The disk of `root`, asked for while `isWatching`, by one ask at a time whoever shows it. More than `space` is read
 * again each time the screen comes into view, what the worktrees hold only once it is five minutes old or changed.
 */
export function useDiskRun(root: string, isWatching: boolean, reads: DiskReads = 'output'): DiskRun {
  const now = useSyncExternalStore(subscribe, current, current);
  useEffect(() => (isWatching ? watch(root, reads) : undefined), [root, isWatching, reads]);
  return now.root === root ? now : idleDisk(root);
}
