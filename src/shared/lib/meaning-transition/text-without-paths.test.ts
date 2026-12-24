import { describe, expect, it, vi } from 'vitest';

import { textWithoutPaths } from './text-without-paths';

describe('textWithoutPaths', () => {
  it.each([
    ['a macOS path between backticks', 'Build a first map of `/Users/probe/dev/shop front`.', 'Build a first map of `shop front`.'],
    ['a Linux path in a sentence', 'Read /home/probe/dev/shop/src/pay.ts and explain', 'Read pay.ts and explain'],
    ['a Windows path between quotes', 'Open "C:\\Users\\probe\\dev\\shop front"', 'Open "shop front"'],
    ['a Windows path with forward slashes', 'Open C:/Users/probe/dev/shop', 'Open shop'],
    ['another drive', 'Open D:\\work\\shop', 'Open shop'],
    ['another disk', 'Open /Volumes/Work/shop and /opt/work/till', 'Open shop and till'],
    ['a network share', 'Open \\\\server\\home\\probe\\shop', 'Open shop'],
    ['a network share with forward slashes', 'Open //server/home/probe/shop', 'Open shop'],
    ['a shared folder that is no home', 'Open //server/work/shop', 'Open shop'],
    ['a file address', 'See file:///Users/probe/dev/shop/a.md', 'See a.md'],
    ['a file address in capitals', 'See FILE:///Users/probe/dev/shop/a.md', 'See a.md'],
    ['a file address with a host', 'See file://localhost/home/probe/shop/a.md', 'See a.md'],
    ['a file address on Windows', 'See file:///C:/Users/probe/shop/a.md', 'See a.md'],
    ['a file address on another disk', 'See file:///Volumes/Work/shop/a.md', 'See a.md'],
    ['an editor address', 'See vscode://file/Users/probe/dev/shop/a.md', 'See a.md'],
    ['an encoded path', 'See %2FUsers%2Fprobe%2Fshop and C%3A%5CUsers%5Cprobe%5Ctill', 'See shop and till'],
    ['a dropped path with an escaped space', 'Read /Users/probe/my\\ shop/a.md', 'Read a.md'],
    ['an unquoted name with a space', 'Read /Users/probe name/shop/a.md', 'Read a.md'],
    ['a path inside Korean corner quotes', '「/Users/probe/dev/shop」 폴더를 정리해줘', '「shop」 폴더를 정리해줘'],
    ['a path inside Korean double quotes', '“/Users/probe/dev/shop” 폴더', '“shop” 폴더'],
    ['a path inside Korean single quotes', '‘/Users/probe/dev/shop’ 폴더', '‘shop’ 폴더'],
    ['a path inside double corner quotes', '『/Users/probe/dev/shop』 폴더', '『shop』 폴더'],
    ['a path after a bracket', 'The folder (/Users/probe/dev/shop) is it', 'The folder (shop) is it'],
    ['a path after an equals sign', 'cwd=/Users/probe/dev/shop', 'cwd=shop'],
    ['a path after a colon', '폴더:/Users/probe/dev/shop', '폴더:shop'],
    ['a share after an at sign', '@//nas/home/probe/shop', '@shop'],
    ['a path after an at sign', 'Read @/Volumes/Work/client', 'Read @client'],
    ['a path after a full-width colon', '경로：D:\\client\\plan', '경로：plan'],
    ['a path in bold', 'Read **/opt/client**', 'Read **client**'],
    ['another folder that holds a home', 'x|/mnt/c/Users/probe/shop', 'x|shop'],
    ['a path after a semicolon', 'PATH=/bin;C:\\Users\\probe\\bin', 'PATH=/bin;bin'],
    ['a path cut before its closing quote', 'Build a first map of `/Users/probe/dev/sh', 'Build a first map of `sh'],
  ])('gives %s by its name', (_what, text, expected) => {
    expect(textWithoutPaths(text)).toBe(expected);
  });

  it.each([
    ['macOS', '/Users/probe'],
    ['Linux', '/home/probe'],
    ['Windows', 'C:\\Users\\probe'],
    ['Windows in small letters', 'c:\\users\\probe'],
  ])('gives a home folder itself as ~, whose name is the account: %s', (_system, home) => {
    expect(textWithoutPaths(`List ${home} and "${home}".`)).toBe('List ~ and "~".');
    expect(textWithoutPaths(`List ${home}`, home)).toBe('List ~');
  });

  it.each(['「」', '『』', '“”', '‘’', '""', "''", '``'])('ends a path at the closing quote of %s', (quotes) => {
    const [open, close] = [...quotes];
    expect(textWithoutPaths(`${open}/Users/probe/shop${close}·docs/a.md`)).toBe(`${open}shop${close}·docs/a.md`);
    expect(textWithoutPaths(`${open}/Users/probe${close} 폴더`)).toBe(`${open}~${close} 폴더`);
    expect(textWithoutPaths(`${open}C:\\Users\\probe middle name${close} 폴더`)).toBe(`${open}~${close} 폴더`);
  });

  it.each([
    ['a compiler flag', '-I/home/probe/include', '-I~/include'],
    ['a Korean word', '폴더/Users/probe/shop', '폴더~/shop'],
    ['a letter', 'at/Users/probe/shop', 'at~/shop'],
    ['the address of another computer', 'smb://nas/home/probe/shop', 'smb://nas~/shop'],
    ['a share after an at sign', '@//nas/home/probe', '@//nas~'],
  ])('leaves no account name behind %s', (_what, text, expected) => {
    expect(textWithoutPaths(text)).toBe(expected);
  });

  it.each([
    ['unquoted, with spaces', '/Users/probe name/shop front/a.md', 'shop front/a.md'],
    ['escaped', '/Users/probe\\ name/shop\\ front', 'shop front'],
    ['encoded', '%2FUsers%2Fprobe%20name%2Fshop%20front', 'shop front'],
    ['in an address', 'file:///Users/probe%20name/shop%20front/a.md', 'shop front/a.md'],
    ['in small letters', '/users/probe name/shop front', 'shop front'],
    ['behind a letter', 'at/Users/probe name/shop front', 'atshop front'],
    ['only as far as the account', '/Users/probe name/other folder', 'other folder'],
  ])('knows the open folder %s', (_what, text, expected) => {
    expect(textWithoutPaths(`Read: ${text}`, '/Users/probe name/shop front')).toBe(`Read: ${expected}`);
  });

  it('knows the open folder on every system and in both spellings of a Korean name', () => {
    expect(textWithoutPaths('Open c:/Users/probe/dev/shop/a.md', 'C:\\Users\\probe\\dev\\shop')).toBe('Open shop/a.md');
    expect(textWithoutPaths('{"cwd":"C:\\\\Users\\\\probe\\\\shop"}', 'C:\\Users\\probe\\shop')).toBe('{"cwd":"shop"}');
    expect(textWithoutPaths('/data/가게 정리'.normalize('NFC'), '/data/가게'.normalize('NFD')).normalize('NFC')).toBe('가게 정리');
    expect(textWithoutPaths('src/home/probe/a.md', '/home/probe/shop')).toBe('src~/a.md');
  });

  it.each([
    'Compare https://example.com/Users/probe/shop and http://a.b/home/probe with the map',
    'Use /ontology-sync and/or the wiki',
    'Run "/ontology-sync capabilities/checkout" once',
    'GET /api/users/42 answers 404, /users/login does not',
    'sed s/foo/bar/g and /foo/bar/g',
    'Move src/home/index.ts to src/views/home/ui',
    'Is 1/2 of capabilities/checkout done?',
    'Copy s3://bucket/reports/may there',
    'Tidy the folder.',
    'Compare ./tmp/a, ../opt/b and ~/Library/c with -I/opt/include',
  ])('leaves text that names no path alone: %s', (text) => {
    expect(textWithoutPaths(text)).toBe(text);
    expect(textWithoutPaths(text, '/')).toBe(text);
    expect(textWithoutPaths(text, '/Users/someone/dev/shop')).toBe(text);
  });

  it('reads a long paste once, looking only a little way back from each home folder', () => {
    const paste = 'src/home/probe/a.md and /home/probe/b.md, '.repeat(2_000);
    const looks = vi.spyOn(RegExp.prototype, 'test');
    try {
      textWithoutPaths(paste);
      expect(looks.mock.calls.length).toBeGreaterThan(2_000);
      expect(Math.max(...looks.mock.calls.map(([text]) => text.length))).toBeLessThanOrEqual(200);
    } finally {
      looks.mockRestore();
    }
  });
});
