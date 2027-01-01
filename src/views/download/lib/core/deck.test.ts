import { describe, expect, it } from 'vitest';
import { cameAt, playedAt, settledAt, wordsAt } from './deck';

const STOPS = [[0.5, 1], [0.4, 1]];

describe('the parts under a finger', () => {
  it('brings a part in before its pieces move', () => {
    for (let turn = 0; turn <= 2; turn += 0.01) if (playedAt(turn, 1) > 0) expect(cameAt(turn, 1)).toBe(1);
  });

  it('never shows the words of two parts at once', () => {
    for (let turn = 0; turn <= 2; turn += 0.005) expect(wordsAt(turn, 0, 1) * wordsAt(turn, 1, 1)).toBe(0);
  });

  it('rests only where no piece is half in, no part is half way and none stands empty', () => {
    for (let turn = 0; turn <= 2; turn += 0.01) {
      for (const isForward of [true, false]) {
        const rest = settledAt(turn, isForward, STOPS);
        const index = Math.min(1, Math.floor(rest + 1e-9));
        expect([0, 1]).toContain(Math.round(cameAt(rest, 1) * 1e6) / 1e6);
        if (rest > 0) expect(STOPS[index]!.some((stop) => Math.abs(stop - playedAt(rest, index)) < 1e-6)).toBe(true);
      }
    }
  });
});
