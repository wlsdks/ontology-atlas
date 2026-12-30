import type { AmountKept, BuildOutputClearing, BuildOutputRead, BuildOutputStep, LastBuildOutputClear } from '@/shared/contract/work-status';

import { diskGigabytes } from './units';

type Offered = Extract<BuildOutputRead, { kind: 'offered' }>;
/** The disk as a screen draws it: a clear stands from its press on, before Rust names it. */
export type OfferedDisk = Omit<Offered, 'clearing'> & { clearing: Pick<BuildOutputClearing, 'phase' | 'step'> | null };

/** One `workStatus.disk` sentence with what it names. */
export type DiskLine =
  | { key: 'measuring' | 'clearing' | 'noGain' | 'failed' | 'partly' | 'nothing' | 'none' | 'ruleChecked' }
  | { key: 'ruleMissed'; sinceMs: number }
  | { key: 'line'; sizeGb: number }
  /** More can go after this step: Clean up says the whole amount. */
  | { key: 'firstOfMore'; sizeGb: number }
  | { key: 'result' | 'resultShort' | 'ruleResult'; sizeGb: number; endedAt: string };

export type DiskNote = 'slower' | 'ruled' | 'startsOver' | 'stays' | 'inUse' | 'inUseMerged' | 'noGain';

export type DiskButton =
  | { kind: 'clear'; step: BuildOutputStep; isPrimary: boolean }
  | { kind: 'clearMore'; step: BuildOutputStep; sizeGb: number }
  | { kind: 'stop'; isStopping: boolean }
  | { kind: 'cleanUp' };

export interface DiskRow {
  line: DiskLine;
  /** `null` where the block is one row shorter. */
  note: DiskNote | null;
  button: DiskButton | null;
}

export interface DiskFigures {
  totalGb: number;
  freeGb: number;
  /** 0 to 1. */
  usedShare: number;
  /** Of `usedShare`: what the next press would clear. */
  clearableShare: number;
  tone: 'plain' | 'low' | 'full';
}

/** The rule asks the disk each minute; after this long without an answer the line says so. */
const MISSED_AFTER_MS = 10 * 60_000;

const GB_OF: Record<AmountKept, number> = { gb25: 25, gb50: 50, gb100: 100, gb200: 200, gb300: 300 };
export const amountGb = (amount: AmountKept): number => GB_OF[amount];

const FULL_GB = 5;

/** Whole GB, cut and not rounded: they are the digits before the point in System Settings (994.61 GB). */
export function diskFiguresOf(disk: OfferedDisk): DiskFigures {
  const { freeBytes, diskBytes } = disk;
  const freeGb = diskGigabytes(freeBytes);
  const usedShare = diskBytes > 0 ? Math.min(1, Math.max(0, 1 - freeBytes / diskBytes)) : 0;
  return {
    totalGb: Math.floor(diskGigabytes(diskBytes)),
    freeGb: Math.floor(freeGb),
    usedShare,
    clearableShare: diskBytes > 0 ? Math.min(usedShare, (nextStep(disk)?.sizeGb ?? 0) / diskGigabytes(diskBytes)) : 0,
    tone: freeGb < FULL_GB ? 'full' : disk.isLow ? 'low' : 'plain',
  };
}

/** What a press would clear, never more than it gives: whole GB, to 5 above 20. */
export function clearableGb(bytes: number): number {
  const gb = Math.floor(diskGigabytes(bytes));
  return gb > 20 ? gb - (gb % 5) : gb;
}

/** How much free space grew: whole GB, with one decimal under 1; 0 reads as no growth. */
export function gainedGb(bytes: number): number {
  const gb = diskGigabytes(bytes);
  return gb >= 1 ? Math.floor(gb) : Math.floor(gb * 10) / 10;
}

/** What the next press clears: the step that costs the next build least, while it gives 1 GB. */
export function nextStep({ figure }: OfferedDisk): { step: BuildOutputStep; sizeGb: number } | null {
  if (figure === null) return null;
  const incremental = clearableGb(figure.incrementalBytes);
  if (incremental > 0) return { step: 'incremental', sizeGb: incremental };
  const whole = clearableGb(figure.wholeProfileBytes);
  return whole > 0 ? { step: 'whole-profile', sizeGb: whole } : null;
}

const costOf = (step: BuildOutputStep): DiskNote => (step === 'incremental' ? 'slower' : 'startsOver');

function endedRow(disk: OfferedDisk, { ending, endedAt }: LastBuildOutputClear): DiskRow | null {
  const next = nextStep(disk);
  const step = next?.step ?? 'incremental';
  // A press takes what a reading counted, so without one there is none.
  const clear = (isPrimary: boolean): DiskButton | null => (disk.figure === null ? null : { kind: 'clear', step, isPrimary });
  if (ending.kind === 'nothing-to-clear') return null;
  if (ending.kind === 'failed') {
    return { line: { key: 'failed' }, note: costOf(step), button: clear(disk.isLow) };
  }
  const sizeGb = 'gainedBytes' in ending ? gainedGb(ending.gainedBytes) : 0;
  if (sizeGb <= 0 && ending.kind === 'cleared-in-part') {
    return { line: { key: 'partly' }, note: costOf(step), button: next && clear(disk.isLow) };
  }
  if (sizeGb <= 0) {
    // Step two is never pressed without its cost and its amount in sight.
    if (next?.step === 'whole-profile') return { line: { key: 'noGain' }, note: costOf(next.step), button: { kind: 'clearMore', ...next } };
    const isDone = disk.figure !== null && next === null;
    return { line: { key: 'noGain' }, note: 'noGain', button: isDone ? null : clear(false) };
  }
  return next
    ? { line: { key: 'resultShort', sizeGb, endedAt }, note: costOf(next.step), button: { kind: 'clearMore', ...next } }
    : { line: { key: 'result', sizeGb, endedAt }, note: 'stays', button: null };
}

const nothingRow = (canCleanUp: boolean): DiskRow => canCleanUp
  ? { line: { key: 'nothing' }, note: 'inUseMerged', button: { kind: 'cleanUp' } }
  : { line: { key: 'nothing' }, note: 'inUse', button: null };

/** While Atlas clears by itself there is no Clear: the row below says under which amount it does, and ends it. */
function ruledRow({ rule, clearing, lastClear }: OfferedDisk, canCleanUp: boolean, nowMs: number): DiskRow {
  if (clearing !== null) return { line: { key: 'clearing' }, note: costOf(clearing.step), button: null };
  const checkedAtMs = rule?.checkedAt ? Date.parse(rule.checkedAt) : null;
  if (checkedAtMs !== null && nowMs - checkedAtMs > MISSED_AFTER_MS) return { line: { key: 'ruleMissed', sinceMs: checkedAtMs }, note: 'stays', button: null };
  if (rule?.hasFailed) return { line: { key: lastClear?.ending.kind === 'free-space-did-not-grow' ? 'noGain' : 'failed' }, note: 'stays', button: null };
  if (rule?.isRunningOut) return nothingRow(canCleanUp);
  const sizeGb = lastClear?.isByRule && 'gainedBytes' in lastClear.ending ? gainedGb(lastClear.ending.gainedBytes) : 0;
  if (lastClear !== null && sizeGb > 0) return { line: { key: 'ruleResult', sizeGb, endedAt: lastClear.endedAt }, note: 'ruled', button: null };
  return { line: { key: 'ruleChecked' }, note: 'ruled', button: null };
}

/**
 * The line, the note and the button under the disk's bar. `canCleanUp`: merged worktrees can go, or are going.
 */
export function diskRowOf(disk: OfferedDisk, canCleanUp: boolean, nowMs = Date.now()): DiskRow {
  const { figure, clearing, lastClear } = disk;
  if (disk.rule?.keepsFree) return ruledRow(disk, canCleanUp, nowMs);
  if (clearing !== null) {
    const button: DiskButton | null = clearing.phase === 'awaiting-space' ? null : { kind: 'stop', isStopping: clearing.phase === 'stopping' };
    return { line: { key: 'clearing' }, note: costOf(clearing.step), button };
  }
  const hasGained = lastClear !== null && 'gainedBytes' in lastClear.ending;
  if (figure !== null && !figure.hasOutput && !hasGained) return { line: { key: 'none' }, note: null, button: null };
  const ended = lastClear && endedRow(disk, lastClear);
  if (ended) return ended;
  if (figure === null) return { line: { key: 'measuring' }, note: 'slower', button: null };
  const next = nextStep(disk);
  const hasMore = next?.step === 'incremental' && clearableGb(figure.wholeProfileBytes) > next.sizeGb;
  if (next) return { line: { key: hasMore ? 'firstOfMore' : 'line', sizeGb: next.sizeGb }, note: costOf(next.step), button: { kind: 'clear', step: next.step, isPrimary: disk.isLow } };
  return nothingRow(canCleanUp);
}
