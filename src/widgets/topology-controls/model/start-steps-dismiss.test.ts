import { afterEach, describe, expect, it } from 'vitest';

import { skipStartSteps, startStepsSkipped } from './start-steps-dismiss';

describe('the first-steps card, skipped per folder', () => {
  afterEach(() => window.localStorage.clear());

  it('stays skipped in its own folder and shows in every other, before and after a visit there', () => {
    skipStartSteps('/work/a');
    expect(startStepsSkipped('/work/b')).toBe(false);
    skipStartSteps('/work/b');
    expect([startStepsSkipped('/work/a'), startStepsSkipped('/work/b')]).toEqual([true, true]);
  });

  it('outlives the session, and shows again when what is stored cannot be read', () => {
    skipStartSteps('/work/a');
    window.sessionStorage.clear();
    expect(startStepsSkipped('/work/a')).toBe(true);
    window.localStorage.setItem(window.localStorage.key(0)!, '{broken');
    expect(startStepsSkipped('/work/a')).toBe(false);
  });

  it('remembers nothing with no folder open', () => {
    skipStartSteps(null);
    expect(window.localStorage.length).toBe(0);
    expect(startStepsSkipped(null)).toBe(false);
  });
});
