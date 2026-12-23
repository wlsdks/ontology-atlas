import { describe, expect, it } from 'vitest';

import { requestWithoutPaths } from './request-without-paths';

describe('requestWithoutPaths', () => {
  it.each([
    ['a macOS path between backticks', 'Build a first map of `/Users/probe/dev/shop front`.', 'Build a first map of `shop front`.'],
    ['a Linux path in a sentence', 'Read /home/probe/dev/shop/src/pay.ts and explain', 'Read pay.ts and explain'],
    ['a Windows path between quotes', 'Open "C:\\Users\\probe\\dev\\shop front"', 'Open "shop front"'],
    ['a Windows path with forward slashes', 'Open C:/Users/probe/dev/shop', 'Open shop'],
    ['a network share', 'Open \\\\server\\home\\probe\\shop', 'Open shop'],
    ['a file address', 'See file:///Users/probe/dev/shop/a.md', 'See a.md'],
    ['a dropped path with an escaped space', 'Read /Users/probe/my\\ shop/a.md', 'Read a.md'],
    ['a path inside Korean quotes', '「/Users/probe/dev/shop」 폴더를 정리해줘', '「shop」 폴더를 정리해줘'],
    ['a home folder itself, whose name is the account', 'List /Users/probe and "C:\\Users\\probe"', 'List ~ and "~"'],
    ['a path cut before its closing quote', 'Build a first map of `/Users/probe/dev/sh', 'Build a first map of `sh'],
  ])('gives %s by its name', (_what, text, expected) => {
    expect(requestWithoutPaths(text)).toBe(expected);
  });

  it('reads a known folder whole although it has a space and no quotes', () => {
    expect(requestWithoutPaths('폴더: /Users/probe name/shop front/a.md', ['/Users/probe name/shop front', null]))
      .toBe('폴더: shop front/a.md');
  });

  it.each([
    'Compare https://example.com/users/probe/shop with the map',
    'Use /ontology-sync and/or the wiki',
    'Is 1/2 of capabilities/checkout done?',
    'Tidy the folder.',
  ])('leaves text that names no path alone: %s', (text) => {
    expect(requestWithoutPaths(text, ['/'])).toBe(text);
  });
});
