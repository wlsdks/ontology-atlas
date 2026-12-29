import type { HarnessImproveKind, HarnessImproveProblemArgs } from '@/shared/lib/harness-improve/tauri-harness-improve';

/** The kinds one figure decides against a limit; the others are drawn by their evidence. */
export type ExcessKind = Exclude<HarnessImproveKind, 'repeatCommand' | 'overlap'>;

export interface Excess {
  kind: ExcessKind;
  figure: number;
  limit: number;
}

export interface ExcessField {
  dots: number;
  dotsToLimit: number;
  /** What one dot stands for, as the key says it: calls, tokens, characters, seconds or turns. */
  amountPerDot: number;
}

const MAX_DOTS = 3_000;

const FIGURE_KEY: Readonly<Record<ExcessKind, 'calls' | 'contextTokens' | 'sizeChars' | 'longestMinutes' | 'largest'>> = {
  wideSubagent: 'calls',
  longSession: 'contextTokens',
  bigOutput: 'sizeChars',
  longCall: 'longestMinutes',
  waitTurns: 'largest',
};

/** One dot's amount, and how many of that amount one unit of the figure holds (60 seconds a minute). */
const DOT: Readonly<Record<ExcessKind, { amount: number; amountInUnit: number }>> = {
  wideSubagent: { amount: 1, amountInUnit: 1 },
  longSession: { amount: 1_000, amountInUnit: 1 },
  bigOutput: { amount: 100, amountInUnit: 1 },
  longCall: { amount: 10, amountInUnit: 60 },
  waitTurns: { amount: 1, amountInUnit: 1 },
};

function isExcessKind(kind: HarnessImproveKind): kind is ExcessKind {
  return kind in FIGURE_KEY;
}

/** The largest figure and its limit, or null when the kind has none or this one is not past it. */
export function excessOf(kind: HarnessImproveKind, problem: HarnessImproveProblemArgs): Excess | null {
  if (!isExcessKind(kind)) return null;
  const figure = problem[FIGURE_KEY[kind]];
  const { limit } = problem;
  return typeof figure === 'number' && typeof limit === 'number' && figure > limit ? { kind, figure, limit } : null;
}

/** The smallest of 1, 2, 5, 10, 20, 50… that is at least `ratio`. O(log ratio). */
function roundStep(ratio: number): number {
  for (let decade = 1; ; decade *= 10) {
    const step = [1, 2, 5].find((digit) => digit * decade >= ratio);
    if (step !== undefined) return step * decade;
  }
}

/** The dots a figure is drawn as, at least one of them past the limit. */
export function excessField({ kind, figure, limit }: Excess): ExcessField {
  const { amount, amountInUnit } = DOT[kind];
  const total = figure * amountInUnit;
  const amountPerDot = amount * roundStep(total / amount / MAX_DOTS);
  const dotsToLimit = Math.max(1, Math.round((limit * amountInUnit) / amountPerDot));
  return { dots: Math.max(dotsToLimit + 1, Math.round(total / amountPerDot)), dotsToLimit, amountPerDot };
}

export function dotSizePx(dots: number): { pitchPx: number; sidePx: number } {
  if (dots > 1_500) return { pitchPx: 5, sidePx: 3 };
  if (dots > 500) return { pitchPx: 8, sidePx: 6 };
  return { pitchPx: 12, sidePx: 9 };
}
