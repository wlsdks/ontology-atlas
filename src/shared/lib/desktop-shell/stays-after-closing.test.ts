import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasMenuBar, hasTaskbar, staysAfterClosing } from './stays-after-closing';

const SYSTEMS = {
  Mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  Windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
  Linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
};

describe('where Atlas goes on without its window', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['Mac', { menuBar: true, taskbar: false, stays: true }],
    ['Windows', { menuBar: false, taskbar: true, stays: true }],
    ['Linux', { menuBar: false, taskbar: false, stays: false }],
  ] as const)('%s', (system, expected) => {
    vi.stubGlobal('navigator', { userAgent: SYSTEMS[system] });
    expect({ menuBar: hasMenuBar(), taskbar: hasTaskbar(), stays: staysAfterClosing() }).toEqual(expected);
  });
});
