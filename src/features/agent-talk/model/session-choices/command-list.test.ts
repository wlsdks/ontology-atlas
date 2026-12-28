import { describe, expect, it } from 'vitest';

import { commandsFor, EVERYDAY_COMMANDS, firstToRun, toWriteWhole } from './command-list';

const listed = [
  { name: 'context', what: 'See how full it is' },
  { name: 'compact', what: 'Make room' },
  { name: 'review-pr', what: 'Mine' },
  { name: 'apps/web:deploy', what: 'Send it' },
];
const names = (typed: string) => commandsFor(listed, typed).map(({ name }) => name);

describe('what fits a typed command', () => {
  it('has all of them behind a bare slash, in their own order', () => {
    expect(names('')).toEqual(['context', 'compact', 'review-pr', 'apps/web:deploy']);
  });

  it('puts a name that begins so before one of whose parts does, and what it is for last', () => {
    expect(names('COM')).toEqual(['compact']);
    expect(names('dep')).toEqual(['apps/web:deploy']);
    expect(names('pr')).toEqual(['review-pr']);
    expect(names('room')).toEqual(['compact']);
    expect(names('nothing')).toEqual([]);
  });

  it('has one row for a name that two lists tell', () => {
    expect(commandsFor([...listed, { name: 'compact', what: 'Another' }], 'comp')).toEqual([listed[1]]);
  });
});

describe('what Enter runs before the person moves', () => {
  const first = (typed: string) => firstToRun('claude-code', commandsFor(listed, typed), typed);

  it('is the first whose name begins with what is typed', () => {
    expect(first('')).toBe('context');
    expect(first('comp')).toBe('compact');
  });

  it('is what was typed where only a part or the meaning of another fits', () => {
    expect(first('deploy')).toBeNull();
    expect(first('room')).toBeNull();
  });

  it('is never one of their own that is only begun, as what is typed may be a command by itself', () => {
    expect(first('review')).toBeNull();
    expect(first('review-pr')).toBe('review-pr');
  });

  it('writes the rest of such a name, unless what is typed is another command', () => {
    const whole = (typed: string) => toWriteWhole('claude-code', commandsFor(listed, typed), typed);
    expect(whole('rev')).toBe('review-pr');
    expect(whole('review')).toBeNull();
    expect(whole('review-pr')).toBeNull();
    expect(whole('comp')).toBeNull();
    expect(whole('deploy')).toBeNull();
  });

  it('holds for every everyday command: none of them begins another', () => {
    for (const names of Object.values(EVERYDAY_COMMANDS)) {
      for (const name of names) expect(names.filter((other) => other.startsWith(name))).toEqual([name]);
    }
  });
});

it('begins with a command that only looks, as Enter behind a bare slash runs it', () => {
  expect(EVERYDAY_COMMANDS['claude-code'][0]).toBe('context');
  expect(EVERYDAY_COMMANDS.codex[0]).toBe('status');
});
