import { describe, expect, it } from 'vitest';

import { homeShort } from './FolderPath';

describe('homeShort', () => {
  it('writes the home folder as ~ on macOS and Linux, and leaves any other path whole', () => {
    expect(homeShort('/Users/probe/dev/atlas')).toBe('~/dev/atlas');
    expect(homeShort('/home/probe')).toBe('~');
    expect(homeShort('/Users/probe-two/x')).toBe('~/x');
    expect(homeShort('/repo/.claude/worktrees/a')).toBe('/repo/.claude/worktrees/a');
    expect(homeShort('/UsersX/probe/a')).toBe('/UsersX/probe/a');
  });
});
