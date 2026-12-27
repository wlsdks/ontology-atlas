import { describe, expect, it } from 'vitest';

import { slashQuery } from './slash-commands';

describe('whether the compose box is choosing a command', () => {
  it('is choosing when it starts with a slash', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/on')).toBe('on');
  });

  it('has passed the choosing stage once whitespace appears, since arguments are already being typed', () => {
    expect(slashQuery('/skill \uc778\uc790')).toBeNull();
    expect(slashQuery('/ ')).toBeNull();
  });

  it('is not choosing for ordinary speech', () => {
    expect(slashQuery('\uc548\ub155')).toBeNull();
    expect(slashQuery('a/b')).toBeNull();
    expect(slashQuery('')).toBeNull();
  });
});
