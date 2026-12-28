import { describe, expect, it } from 'vitest';

import { fileAt, writeFile } from './named-file';

/** `|` is the caret. */
const at = (marked: string) => [marked.replace('|', ''), marked.indexOf('|')] as const;
const typed = (marked: string) => fileAt(...at(marked))?.typed ?? null;
const picked = (marked: string, name: string, program: 'claude-code' | 'codex' = 'claude-code') => {
  const [text, caret] = at(marked);
  const written = writeFile(program, text, fileAt(text, caret)!, name);
  return `${written.text.slice(0, written.caret)}|${written.text.slice(written.caret)}`;
};

describe('fileAt', () => {
  it.each([
    ['@|', ''],
    ['see @src/a|', 'src/a'],
    ['see @sr|c/a and that', 'src/a'],
    ['one\n@두|', '두'],
    ['see @"my no|', 'my no'],
    ['see @"my no|tes.md" now', 'my notes.md'],
    ['see @"docs dir/|"', 'docs dir/'],
  ])('finds what is typed in %s', (marked, expected) => expect(typed(marked)).toBe(expected));

  it.each(['me@exam|ple.com', '|@src', 'see @src |', 'see| @src', '파일@src|', '@"my notes.md" |', 'no sign|'])('finds none in %s', (marked) => {
    expect(typed(marked)).toBeNull();
  });
});

describe('writeFile', () => {
  it('writes for Claude Code what its own picker leaves', () => {
    expect(picked('see @ap| and go on', 'src/app.ts')).toBe('see @src/app.ts |and go on');
    expect(picked('see @ap|', 'src/app.ts')).toBe('see @src/app.ts |');
    expect(picked('see @my|', 'my notes.md')).toBe('see @"my notes.md" |');
    expect(picked('@"docs dir/in|"', 'docs dir/inner.md')).toBe('@"docs dir/inner.md" |');
  });

  it('writes for Codex the path alone, as its picker does', () => {
    expect(picked('see @ap|', 'src/app.ts', 'codex')).toBe('see src/app.ts |');
    expect(picked('see @my|', 'my notes.md', 'codex')).toBe('see "my notes.md" |');
  });

  it('goes on within a folder', () => {
    expect(picked('see @sr| now', 'src/')).toBe('see @src/| now');
    expect(picked('see @do|', 'docs dir/')).toBe('see @"docs dir/|"');
    expect(picked('see @sr|', 'src/', 'codex')).toBe('see @src/|');
  });
});
