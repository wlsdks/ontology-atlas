import { describe, expect, it } from 'vitest';
import { draftWithSeated } from './seated-draft';

describe('draftWithSeated', () => {
  it('keeps what the person wrote and puts the request after it', () => {
    expect(draftWithSeated('half of my own message', null, 'Find x')).toBe('half of my own message\n\nFind x');
    expect(draftWithSeated('Find x, please', 'Find x', 'Find y')).toBe('Find x, please\n\nFind y');
  });

  it('does not write the same request a second time', () => {
    const mine = 'half of my own message\n\nFind x';
    expect(draftWithSeated(mine, null, 'Find x')).toBe(mine);
    expect(draftWithSeated('Find x', null, 'Find x')).toBe('Find x');
  });

  it('takes the place of nothing, or of a request nobody touched', () => {
    expect(draftWithSeated(' ', null, 'Find x')).toBe('Find x');
    expect(draftWithSeated('Find x', 'Find x', 'Find y')).toBe('Find y');
  });
});
