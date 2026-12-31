import { describe, expect, it } from 'vitest';

import { commandShownOf, titleIsCommand, spelledOut, spelledOutInProse } from './command-shown';

describe('titleIsCommand', () => {
  it('reads a title of thousands of backticks a fixed number of times', () => {
    const backticks = '`'.repeat(20_000);
    // Any pattern run over the title goes through these; a scan by index does not.
    let patterns = 0;
    const replace = String.prototype.replace;
    String.prototype.replace = function counted(this: string, ...args: Parameters<typeof replace>) {
      if (this.length >= backticks.length && args[0] instanceof RegExp) {
        patterns += 1;
        return this.toString(); // counted, not run: the pattern this guards against never ends
      }
      return replace.apply(this, args);
    } as typeof replace;
    try {
      expect(titleIsCommand(`${backticks} x`, { rawInput: { command: 'x' } })).toBe(false);
      expect(titleIsCommand(backticks, { rawInput: { command: 'x' } })).toBe(false);
    } finally {
      String.prototype.replace = replace;
    }
    expect(patterns).toBe(0);
  });

  it('matches a list only when every argument is text', () => {
    expect(titleIsCommand('git status', { rawInput: { command: ['git', 'status'] } })).toBe(true);
    expect(titleIsCommand('x', { rawInput: { command: [{ toString: 1 }] } })).toBe(false);
  });
});

describe('commandShownOf', () => {
  it('says so when a part is nested too deeply to write out', () => {
    let nested: unknown = 'x';
    for (let depth = 0; depth < 200_000; depth += 1) nested = [nested];
    expect(commandShownOf({ rawInput: { command: ['run', nested] } })).toEqual([{ kind: 'unreadable' }]);
  });
});

describe('prose keeps an emoji of several parts', () => {
  const family = '👨\u200D👩\u200D👧 👩🏽\u200D💻 ❤️\u200D🔥';

  it('leaves the joiner inside an emoji and nowhere else', () => {
    expect(spelledOutInProse(family)).toBe(family);
    expect(spelledOutInProse('rm\u200Dx 👨\u200D a\u202Eb')).toBe('rm\\u{200d}x 👨\\u{200d} a\\u{202e}b');
    expect(spelledOut('👨\u200D👩')).toBe('👨\\u{200d}👩');
  });

  it('writes out a space that is no plain one in a command, and leaves it in prose', () => {
    expect(spelledOut('a\u00A0b\u3000c\u202Fd e')).toBe('a\\u{a0}b\\u{3000}c\\u{202f}d e');
    expect(spelledOutInProse('修正\u3000する\u00A0!')).toBe('修正\u3000する\u00A0!');
  });

  it('writes out a selector that could carry hidden text, and leaves the one of an emoji', () => {
    expect(spelledOutInProse('5️⃣ ⚠️ ✔\uFE0E Fees\uFE0F\uFE01\u{E0100}.')).toBe('5️⃣ ⚠️ ✔\uFE0E Fees\\u{fe0f}\\u{fe01}\\u{e0100}.');
    expect(spelledOut('⚠️\uFE0F rm')).toBe('⚠️\\u{fe0f} rm');
  });

  it('writes out the marks past four on one letter', () => {
    const letter = (marks: number) => `a${'\u0301'.repeat(marks)}`;
    expect(spelledOut(`${letter(6)}b`)).toBe(`${letter(4)}\\u{301}\\u{301}b`);
    expect(spelledOutInProse(`${letter(6)}b`)).toBe(`${letter(4)}\\u{301}\\u{301}b`);
    expect(spelledOut(letter(4).repeat(2))).toBe(letter(4).repeat(2));
  });
});
