import { describe, expect, it } from 'vitest';
import { fitPath, foldersToKeep, graphemeCuts } from './place-fit';

describe('graphemeCuts', () => {
  it('keeps an emoji whole, joiners and modifiers included', () => {
    const coder = '\u{1F469}‍\u{1F4BB}';
    const wave = '\u{1F44B}\u{1F3FD}';
    expect(graphemeCuts(`a${coder}b${wave}`)).toEqual([0, 1, 1 + coder.length, 2 + coder.length, 2 + coder.length + wave.length]);
  });

  it('keeps a Hangul syllable stored as jamo (NFD) whole', () => {
    const name = '한글'.normalize('NFD');
    expect(name.length).toBe(6);
    expect(graphemeCuts(name)).toEqual([0, 3, 6]);
  });
});

describe('fitPath', () => {
  const spanOf = (from: number, to: number) => (to - from) * 7;
  const shown = (text: string, room: number, others: string[] = []) => {
    const cut = fitPath(text, foldersToKeep(text, others), spanOf, graphemeCuts(text), 9, room);
    return cut === null ? text : `${text.slice(0, cut.head)}…${text.slice(cut.tail)}`;
  };

  it('keeps a path that fits whole', () => {
    expect(shown('~/work/acme', 11 * 7)).toBe('~/work/acme');
  });

  it('cuts whole folders from the middle and keeps the last two', () => {
    expect(shown('~/work/2026/north/clients/hanbit', 26 * 7)).toBe('~/work/…/clients/hanbit');
  });

  it('shows one more folder while another path ends the same', () => {
    const [north, south] = ['~/work/2026/north/clients/hanbit', '~/work/2026/south/clients/hanbit'];
    expect(shown(north, 26 * 7, [north, south])).toBe('~/…/north/clients/hanbit');
    expect(shown(south, 26 * 7, [north, south])).toBe('~/…/south/clients/hanbit');
  });

  it('cuts letters when the last folders alone are too long, and keeps both ends', () => {
    const long = '~/work/a-very-long-customer-name-indeed/another-very-long-folder-name-2026';
    const cut = shown(long, 20 * 7);
    expect(cut.startsWith('~/')).toBe(true);
    expect(cut.endsWith('-2026')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(20);
  });

  it('still tells two long customer folders apart once letters give way', () => {
    const place = (region: string) => `~/work/2026/customers-in-the-${region}-region/clients`;
    expect(shown(place('northern'), 28 * 7)).not.toBe(shown(place('southern'), 28 * 7));
  });

  it('never cuts inside a character as it is read', () => {
    const name = '한글'.normalize('NFD');
    const cut = shown(`~/${name}/${name.repeat(3)}`, 14 * 7);
    expect(cut.replace('…', '').length % 3).toBe(cut.startsWith('~/') ? 2 : cut.startsWith('~') ? 1 : 0);
  });

  it('keeps only the ellipsis when nothing else fits', () => {
    expect(shown('~/work/acme', 9)).toBe('…');
  });
});
