import { describe, expect, it } from 'vitest';

import { BIG_OUTPUT_PROPOSAL } from '../improve-state.fixture';
import { excessField, excessOf } from './excess';

const problem = { ...BIG_OUTPUT_PROPOSAL.problem, calls: 2_983, contextTokens: 334_000, sizeChars: 48_210, longestMinutes: 6, largest: 31 };

describe('excessOf', () => {
  it('reads each kind its own largest figure against the limit Rust sent', () => {
    const figures = (['wideSubagent', 'longSession', 'bigOutput', 'longCall', 'waitTurns'] as const).map((kind) => excessOf(kind, { ...problem, limit: 1 })?.figure);
    expect(figures).toEqual([2_983, 334_000, 48_210, 6, 31]);
  });

  it('is null at the limit, without a limit, and for a kind no single figure decides', () => {
    expect(excessOf('longSession', { ...problem, contextTokens: 150_000, limit: 150_000 })).toBeNull();
    expect(excessOf('wideSubagent', problem)).toBeNull();
    expect(excessOf('overlap', { ...problem, limit: 2 })).toBeNull();
  });
});

describe('excessField', () => {
  it('draws one dot a call, a thousand tokens or ten seconds', () => {
    expect(excessField({ kind: 'wideSubagent', figure: 2_983, limit: 80 })).toEqual({ dots: 2_983, dotsToLimit: 80, amountPerDot: 1 });
    expect(excessField({ kind: 'longSession', figure: 334_000, limit: 150_000 })).toEqual({ dots: 334, dotsToLimit: 150, amountPerDot: 1_000 });
    expect(excessField({ kind: 'longCall', figure: 6, limit: 3 })).toEqual({ dots: 36, dotsToLimit: 18, amountPerDot: 10 });
  });

  it('makes a dot stand for more past 3,000 of them', () => {
    expect(excessField({ kind: 'wideSubagent', figure: 3_000, limit: 80 }).amountPerDot).toBe(1);
    expect(excessField({ kind: 'wideSubagent', figure: 3_001, limit: 80 })).toEqual({ dots: 1_501, dotsToLimit: 40, amountPerDot: 2 });
    expect(excessField({ kind: 'bigOutput', figure: 5_000_000, limit: 15_000 })).toEqual({ dots: 2_500, dotsToLimit: 8, amountPerDot: 2_000 });
  });

  it('always draws a dot past the limit and one up to it', () => {
    expect(excessField({ kind: 'longSession', figure: 150_100, limit: 150_000 })).toMatchObject({ dots: 151, dotsToLimit: 150 });
    expect(excessField({ kind: 'wideSubagent', figure: 9_000_000, limit: 80 }).dotsToLimit).toBe(1);
  });
});
