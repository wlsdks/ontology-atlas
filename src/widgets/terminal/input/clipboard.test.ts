import { describe, expect, it } from 'vitest';

import { pastedText, withoutTrailingBlankLines } from './clipboard';

describe('withoutTrailingBlankLines', () => {
  it('drops the empty rows after the last line and keeps the ones between lines', () => {
    expect(withoutTrailingBlankLines('one\n\ntwo\n% \n\n\n')).toBe('one\n\ntwo\n%');
    expect(withoutTrailingBlankLines('two  words')).toBe('two  words');
  });
});

describe('pastedText', () => {
  it('keeps lines, tabs and every letter, and drops what would press a key', () => {
    expect(pastedText('a\tb\r\n한글 👩‍💻\x1b[201~\x03\x9b')).toBe('a\tb\r\n한글 👩‍💻[201~');
  });
});
