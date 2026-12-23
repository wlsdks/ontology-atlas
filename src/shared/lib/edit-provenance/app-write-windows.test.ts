import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openAppWriteWindow, withinAppWriteWindow, wroteInApp } from './app-write-windows';

describe('app write windows', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000 }));
  afterEach(() => vi.useRealTimers());

  it('covers a write from the opening to the close, and nothing before or after', () => {
    const close = openAppWriteWindow('/covers');
    expect(wroteInApp('/covers', 5_000)).toBe(true);
    vi.setSystemTime(2_000);
    close();
    expect(wroteInApp('/covers', 999)).toBe(false);
    expect(wroteInApp('/covers', 1_000)).toBe(true);
    expect(wroteInApp('/covers', 2_000.7)).toBe(true);
    expect(wroteInApp('/covers', 2_001)).toBe(false);
  });

  it('keeps folders apart and never claims a file with no known time', () => {
    openAppWriteWindow('/one');
    expect(wroteInApp('/other', 1_500)).toBe(false);
    expect(wroteInApp('/one', null)).toBe(false);
  });

  it('closes when the write fails', async () => {
    await expect(withinAppWriteWindow('/fails', () => Promise.reject(new Error('disk')))).rejects.toThrow('disk');
    expect(wroteInApp('/fails', 1_001)).toBe(false);
  });

  it('keeps an open window however many later ones end', () => {
    openAppWriteWindow('/long');
    for (let turn = 0; turn < 200; turn += 1) openAppWriteWindow('/short')();
    expect(wroteInApp('/long', 9_000)).toBe(true);
  });
});
