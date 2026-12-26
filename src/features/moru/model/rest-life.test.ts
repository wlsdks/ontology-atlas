import { describe, expect, it } from 'vitest';

import { afterRestMove, nextRestMove, restBegins } from './rest-life';

const MINUTE = 60_000;

describe('his life at rest', () => {
  it('blinks at most every 40 to 90 seconds', () => {
    expect(nextRestMove(restBegins(0), 0, 0)).toEqual({ move: 'blink', afterMs: 40_000 });
    expect(nextRestMove(restBegins(0), 0, 1)).toEqual({ move: 'blink', afterMs: 90_000 });
  });

  it('dozes off once after five minutes and then only looks round', () => {
    const awake = restBegins(0);
    expect(nextRestMove(awake, 4.5 * MINUTE, 0)).toEqual({ move: 'doze', afterMs: 30_000 });
    const asleep = afterRestMove(awake, 'doze', 5 * MINUTE);
    expect(nextRestMove(asleep, 5 * MINUTE, 0)).toEqual({ move: 'look', afterMs: 5 * MINUTE });
    const up = afterRestMove(asleep, 'look', 10 * MINUTE);
    expect(nextRestMove(up, 10 * MINUTE, 0)).toEqual({ move: 'blink', afterMs: 40_000 });
  });

  it('does not make up at once for a movement he had to skip', () => {
    expect(nextRestMove(restBegins(0), 7 * MINUTE, 0.5)).toEqual({ move: 'doze', afterMs: 40_000 });
  });
});
