import { describe, expect, it } from 'vitest';

import { commandShownOf, titleIsCommand } from './command-shown';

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
