import { useEffect, useSyncExternalStore } from 'react';

import type { Amount, BuildOutputRead, BuildOutputStep } from '@/shared/contract/work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { clearBuildOutput, readBuildOutput, setBuildOutputRule, stopClearingBuildOutput } from '@/shared/lib/work-status/tauri-build-output';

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

export const idleDisk = (root: string): DiskRun => ({ root, isAnswered: false, read: null, press: null, endings: 0, said: 0, hasFreed: false, isRuleRefused: false });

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
  const next: DiskRun = { ...run, isAnswered: true, read, press, hasFreed: false };
  const now = diskNow(next);
  if (before === null || now === null || before.clearing === null) return next;
  return { ...next, endings: run.endings + (now.clearing === null ? 1 : 0), hasFreed: now.freeBytes > before.freeBytes };
}

/** From the end of a clear until its figure is asked for, there is none and none is on its way. */
const needsFigure = ({ read }: DiskRun) => read?.kind === 'offered' && read.clearing === null && read.figure === null && !read.isMeasuring;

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

/** Who shows the disk now, the bar and the panel over it at once among them: whether each shows what could be cleared, for which alone every build is read. */
const watchers = new Set<{ withFigure: boolean }>();
const isWatched = () => watchers.size > 0;
const readsFigures = () => [...watchers].some(({ withFigure }) => withFigure);
/** Only the last ask is taken: one that began before a press or its end would tell of the time before. */
let lastAsk = 0;
let cancelNext: CancelDelay | null = null;

async function ask(readsFigure: boolean): Promise<void> {
  const mine = ++lastAsk;
  cancelNext?.();
  const reply = await readBuildOutput(run.root, readsFigure);
  if (mine !== lastAsk) return;
  const wasClearing = diskNow(run)?.clearing != null;
  set(withAnswer(run, reply.kind === 'ok' && reply.value !== null ? reply.value : 'failed'));
  cancelNext = pollAgain(() => void ask(readsFigures() && needsFigure(run)), isBusy(run, wasClearing) ? BUSY_ASK_MS : REST_ASK_MS);
}

function watch(root: string, withFigure: boolean) {
  if (run.root !== root) set(idleDisk(root));
  const watcher = { withFigure };
  watchers.add(watcher);
  void ask(withFigure);
  return () => {
    watchers.delete(watcher);
    // Whoever still shows it goes on from what is true now.
    if (isWatched()) return void ask(false);
    lastAsk += 1;
    cancelNext?.();
  };
}

/** The clear this page began last, beside `run`: it goes on when the page turns to another repository. */
let begun: { root: string; isOver: boolean } | null = null;

/** Clears one step. A second press while one is under way does nothing. */
export async function pressClear(step: BuildOutputStep): Promise<void> {
  const { root } = run;
  if (diskNow(run)?.clearing !== null) return;
  const clear = { root, isOver: false };
  begun = clear;
  set({ ...run, press: { step, state: 'sent', isRefused: false, isStopWanted: false } });
  void ask(false);
  const reply = await clearBuildOutput(root, step);
  clear.isOver = true;
  if (begun !== clear || run.root !== root || run.press === null) return;
  // That nothing was left to clear is an answer, and the figure read again says it. After an answer that was
  // lost, folders may have gone: what the read tells of the clear stands.
  const isRefused = reply.kind === 'failed' && reply.failure.code !== 'build-output-nothing-to-clear' && reply.failure.code !== 'build-output-stopped';
  set({ ...run, press: { ...run.press, state: 'settled', isRefused } });
  if (isWatched()) void ask(reply.kind === 'failed');
}

/** Ends the clear after the folder that goes now. */
export async function pressStop(): Promise<void> {
  const clear = begun;
  if (clear === null || clear.isOver) await stopClearingBuildOutput();
  else {
    if (run.press !== null) set({ ...run, press: { ...run.press, isStopWanted: true } });
    await stopOnceHeard(clear);
  }
  if (isWatched()) void ask(false);
}

/**
 * Rust hears a stop only from the first folder's turn; until then it looks through every worktree. So
 * the stop is kept, and sent once the read says that it clears, whatever screen is open by then.
 */
async function stopOnceHeard(clear: { root: string; isOver: boolean }): Promise<void> {
  while (!clear.isOver) {
    const reply = await readBuildOutput(clear.root, false);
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
  if (isWatched()) await ask(false);
}

/** The endings up to this one were told: none is told again when the tab is opened later. */
export function markSaid(endings: number): void {
  if (endings > run.said) set({ ...run, said: endings });
}

/**
 * The disk of `root`, asked for while `isWatching`, by one ask at a time whoever shows it. `withFigure` reads what could
 * be cleared again each time the screen comes into view.
 */
export function useDiskRun(root: string, isWatching: boolean, withFigure = true): DiskRun {
  const now = useSyncExternalStore(subscribe, current, current);
  useEffect(() => (isWatching ? watch(root, withFigure) : undefined), [root, isWatching, withFigure]);
  return now.root === root ? now : idleDisk(root);
}
