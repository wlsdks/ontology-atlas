import { describe, expect, it } from 'vitest';

import { openAppWriteWindow, withinAppWriteWindow, wroteInApp } from './app-write-windows';

describe('app write windows', () => {
  it('covers a write from the opening to the close, and nothing before or after', () => {
    const before = Date.now();
    const close = openAppWriteWindow('/covers');
    const opened = Date.now();
    expect(wroteInApp('/covers', before - 1)).toBe(false);
    expect(wroteInApp('/covers', opened + 0.7)).toBe(true);
    expect(wroteInApp('/covers', opened + 60_000)).toBe(true);
    close();
    expect(wroteInApp('/covers', opened)).toBe(true);
    expect(wroteInApp('/covers', Date.now() + 1)).toBe(false);
  });

  it('keeps folders apart and never claims a file with no known time', () => {
    openAppWriteWindow('/one');
    expect(wroteInApp('/other', Date.now())).toBe(false);
    expect(wroteInApp('/one', null)).toBe(false);
  });

  it('claims only the document a write names, and any of the folder when it names none', () => {
    openAppWriteWindow('/named', 'organization/roles/a');
    expect(wroteInApp('/named', Date.now(), 'organization/roles/a')).toBe(true);
    expect(wroteInApp('/named', Date.now(), 'organization/roles/b')).toBe(false);
    expect(wroteInApp('/named', Date.now())).toBe(false);
    openAppWriteWindow('/whole');
    expect(wroteInApp('/whole', Date.now(), 'organization/roles/b')).toBe(true);
  });

  it('closes when the write fails', async () => {
    await expect(withinAppWriteWindow('/fails', () => Promise.reject(new Error('disk')))).rejects.toThrow('disk');
    expect(wroteInApp('/fails', Date.now() + 1)).toBe(false);
  });

  it('keeps an open window however many later ones end', () => {
    openAppWriteWindow('/long');
    for (let turn = 0; turn < 200; turn += 1) openAppWriteWindow('/short')();
    expect(wroteInApp('/long', Date.now())).toBe(true);
  });
});
