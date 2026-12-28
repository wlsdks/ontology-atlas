import { describe, expect, it } from 'vitest';

import {
  CHAT_WIDTH_DEFAULT,
  CHAT_WIDTH_MIN,
  CHAT_WIDTH_STORAGE_KEY,
  MAP_MIN_WIDTH,
  clampChatWidth,
  defaultChatWidth,
  maxChatWidth,
  readStoredChatWidth,
  writeStoredChatWidth,
} from './panel-width';

/** The rail with names; without them it leaves 12px more. */
const RAIL = 64;

/**
 * The user decides the width, and **we protect the map's share.**
 *
 * What this file pins is not "it can be dragged" but "dragging cannot kill the
 * map" — the first is visible the moment the screen opens, the second is met only
 * by someone who drags a long way on a wide screen.
 */
describe('chat panel width: the user drags it, the map is protected', () => {
  it('on a wide screen the cap is set by what the map needs', () => {
    // 1512 − 64 (rail) − 540 (map) = 908
    expect(maxChatWidth(1512, RAIL)).toBe(1512 - RAIL - MAP_MIN_WIDTH);
    expect(clampChatWidth(2000, 1512, RAIL)).toBe(908);
  });

  it('on a narrow screen the floor wins, so the panel never becomes unreadable', () => {
    /*
     * 800 − 64 − 540 = 196, below the lower bound of 320. Following the arithmetic
     * would turn the panel into vertical text, so a slightly narrower map wins.
     */
    expect(maxChatWidth(800, RAIL)).toBe(CHAT_WIDTH_MIN);
    expect(clampChatWidth(600, 800, RAIL)).toBe(CHAT_WIDTH_MIN);
  });

  it('never goes below the floor', () => {
    expect(clampChatWidth(100, 1512, RAIL)).toBe(CHAT_WIDTH_MIN);
  });

  it('an unmeasurable value falls back to the default, so there is no 0px panel', () => {
    expect(clampChatWidth(Number.NaN, 1512, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
    expect(maxChatWidth(Number.NaN, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
  });

  it('rounds to an integer, because a half-pixel width smears text', () => {
    expect(clampChatWidth(420.4, 1512, RAIL)).toBe(420);
  });

  /**
   * The width nobody chose still has to be a width somebody would pick. At 460 the composer
   * inside it was 368px, which the two pickers divided into about 181px each; 520 makes it
   * 428px and about 211px each, so the tool and the mode read whole in the footer's two-row
   * shape. It stays far below the 908 ceiling a 1512 screen allows, so the map keeps its share.
   */
  it('the default width opens the dock in its whole shape, not its folded one', () => {
    expect(CHAT_WIDTH_DEFAULT).toBeGreaterThan(CHAT_WIDTH_MIN);
    expect(CHAT_WIDTH_DEFAULT).toBeLessThanOrEqual(maxChatWidth(1512, RAIL));
    expect(defaultChatWidth(1512, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
    // The default must survive the clamp unchanged — a default the clamp rewrites is not one.
    expect(clampChatWidth(CHAT_WIDTH_DEFAULT, 1512, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
  });
});

/**
 * Raising the default to 520 once left the 1040 window a 480px map, where a relation caption stopped
 * fitting (`tests/e2e/map/analysis-workbench.spec.ts`, "showing a relationship reveals its hidden endpoint
 * at 1040px"), and every other page folds for no less than 540.
 */
describe('chat panel width: the page keeps the least it folds for', () => {
  it('leaves 540 at the app\u2019s smallest window, opened or dragged', () => {
    expect(defaultChatWidth(1040, RAIL)).toBe(436);
    expect(clampChatWidth(900, 1040, RAIL)).toBe(436);
  });

  it('gives the panel what a rail of icons alone leaves', () => {
    expect(defaultChatWidth(1040, 52)).toBe(448);
    expect(maxChatWidth(1512, 52)).toBe(maxChatWidth(1512, RAIL) + 12);
  });

  it('takes the whole ceiling once the screen can pay for it', () => {
    expect(defaultChatWidth(1512, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
    expect(defaultChatWidth(1920, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
    // The step where the ceiling starts to win: 520 + 64 + 540.
    expect(defaultChatWidth(1124, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
    expect(defaultChatWidth(1123, RAIL)).toBe(519);
  });

  it('still refuses to make an unreadable panel, and still answers an unmeasurable screen', () => {
    // Below both promises the lower bound wins, exactly as it does for a dragged width.
    expect(defaultChatWidth(800, RAIL)).toBe(CHAT_WIDTH_MIN);
    expect(defaultChatWidth(Number.NaN, RAIL)).toBe(CHAT_WIDTH_DEFAULT);
  });
});

describe('chat panel width: storage', () => {
  function fakeStorage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      map,
    };
  }

  it('reads a stored value back unchanged', () => {
    const storage = fakeStorage();
    writeStoredChatWidth(storage, 512);
    expect(storage.map.get(CHAT_WIDTH_STORAGE_KEY)).toBe('512');
    expect(readStoredChatWidth(storage)).toBe(512);
  });

  it('a missing or corrupt value is null, so the caller uses the default', () => {
    expect(readStoredChatWidth(fakeStorage())).toBe(null);
    expect(readStoredChatWidth(fakeStorage({ [CHAT_WIDTH_STORAGE_KEY]: 'wide' }))).toBe(null);
    expect(readStoredChatWidth(fakeStorage({ [CHAT_WIDTH_STORAGE_KEY]: '0' }))).toBe(null);
  });

  it('does not throw when storage is blocked, because the panel must still open', () => {
    const blocked = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readStoredChatWidth(blocked)).toBe(null);
    expect(() => writeStoredChatWidth(blocked, 400)).not.toThrow();
  });
});
