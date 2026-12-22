import { afterEach, describe, expect, it, vi } from 'vitest';

const codeOn = async (platform: string, text: string) => {
  vi.stubGlobal('navigator', { platform });
  vi.resetModules();
  return (await import('./failure-code')).failureCodeOf(text);
};

afterEach(() => vi.unstubAllGlobals());

describe('the path Windows says is not there (os error 3)', () => {
  it.each([
    'The system cannot find the path specified. (os error 3)',
    '지정된 경로를 찾을 수 없습니다. (os error 3)',
  ])('reads %s on Windows as a missing target', async (text) => {
    expect(await codeOn('Win32', text)).toBe('target-missing');
  });

  it.each(['MacIntel', 'Linux x86_64'])('leaves "no such process" alone on %s', async (platform) => {
    expect(await codeOn(platform, 'No such process (os error 3)')).toBeNull();
  });
});
