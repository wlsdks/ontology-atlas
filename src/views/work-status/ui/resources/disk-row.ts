import type { BuildOutputRead, BuildOutputStep, LastBuildOutputClear } from '@/shared/contract/work-status';

import { diskGigabytes } from './resource-form';

export type OfferedDisk = Extract<BuildOutputRead, { kind: 'offered' }>;

/** One `workStatus.disk` sentence with what it names. */
export type DiskLine =
  | { key: 'measuring' | 'clearing' | 'noGain' | 'failed' | 'partly' | 'nothing' | 'none' }
  | { key: 'line'; sizeGb: number }
  | { key: 'result' | 'resultShort'; sizeGb: number; endedAt: string };

export type DiskNote = 'slower' | 'startsOver' | 'stays' | 'inUse' | 'inUseMerged' | 'noGain';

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
  tone: 'plain' | 'low' | 'full';
}

/** Under this share of the disk free, the figure is amber and Clear is the primary button. */
const LOW_SHARE = 0.1;
const FULL_GB = 5;

const isLow = ({ freeBytes, diskBytes }: OfferedDisk) => freeBytes < diskBytes * LOW_SHARE;

/** Whole GB, cut and not rounded: they are the digits before the point in System Settings (994.61 GB). */
export function diskFiguresOf(disk: OfferedDisk): DiskFigures {
  const { freeBytes, diskBytes } = disk;
  const freeGb = diskGigabytes(freeBytes);
  return {
    totalGb: Math.floor(diskGigabytes(diskBytes)),
    freeGb: Math.floor(freeGb),
    usedShare: diskBytes > 0 ? Math.min(1, Math.max(0, 1 - freeBytes / diskBytes)) : 0,
    tone: freeGb < FULL_GB ? 'full' : isLow(disk) ? 'low' : 'plain',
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
function nextStep({ figure }: OfferedDisk): { step: BuildOutputStep; sizeGb: number } | null {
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
  if (ending.kind === 'nothing-to-clear') return null;
  if (ending.kind === 'failed') {
    return { line: { key: 'failed' }, note: costOf(step), button: { kind: 'clear', step, isPrimary: isLow(disk) } };
  }
  const sizeGb = 'gainedBytes' in ending ? gainedGb(ending.gainedBytes) : 0;
  if (sizeGb <= 0 && ending.kind === 'cleared-in-part') {
    return { line: { key: 'partly' }, note: costOf(step), button: next && { kind: 'clear', step, isPrimary: isLow(disk) } };
  }
  if (sizeGb <= 0) {
    // Step two is never pressed without its cost and its amount in sight.
    if (next?.step === 'whole-profile') return { line: { key: 'noGain' }, note: costOf(next.step), button: { kind: 'clearMore', ...next } };
    const isDone = disk.figure !== null && next === null;
    return { line: { key: 'noGain' }, note: 'noGain', button: isDone ? null : { kind: 'clear', step, isPrimary: false } };
  }
  return next
    ? { line: { key: 'resultShort', sizeGb, endedAt }, note: costOf(next.step), button: { kind: 'clearMore', ...next } }
    : { line: { key: 'result', sizeGb, endedAt }, note: 'stays', button: null };
}

/**
 * The line, the note and the button under the disk's bar. `canCleanUp`: merged worktrees can go, or are going.
 */
export function diskRowOf(disk: OfferedDisk, canCleanUp: boolean): DiskRow {
  const { figure, clearing, lastClear } = disk;
  if (clearing !== null) {
    const button: DiskButton | null = clearing.phase === 'awaiting-space' ? null : { kind: 'stop', isStopping: clearing.phase === 'stopping' };
    return { line: { key: 'clearing' }, note: costOf(clearing.step), button };
  }
  const hasGained = lastClear !== null && 'gainedBytes' in lastClear.ending;
  if (figure !== null && !figure.hasOutput && !hasGained) return { line: { key: 'none' }, note: null, button: null };
  const ended = lastClear && endedRow(disk, lastClear);
  if (ended) return ended;
  if (figure === null) return { line: { key: 'measuring' }, note: 'slower', button: { kind: 'clear', step: 'incremental', isPrimary: isLow(disk) } };
  const next = nextStep(disk);
  if (next) return { line: { key: 'line', sizeGb: next.sizeGb }, note: costOf(next.step), button: { kind: 'clear', step: next.step, isPrimary: isLow(disk) } };
  return canCleanUp
    ? { line: { key: 'nothing' }, note: 'inUseMerged', button: { kind: 'cleanUp' } }
    : { line: { key: 'nothing' }, note: 'inUse', button: null };
}
