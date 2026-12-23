import { describe, expect, it } from 'vitest';

import { toolRowPhase, WORKING_SHIMMER_CLASS, workingShimmer } from './working-ink';

describe('working ink', () => {
  it('gives the shimmer only to work still in flight', () => {
    expect(workingShimmer(true)).toBe(WORKING_SHIMMER_CLASS);
    expect(workingShimmer(false)).toBeUndefined();
  });

  it('stills a call that waits on the person, and only a call still open can wait', () => {
    expect(toolRowPhase(true, false)).toBe('running');
    expect(toolRowPhase(true, true)).toBe('awaiting');
    expect(toolRowPhase(false, true)).toBe('settled');
    expect(toolRowPhase(false, false)).toBe('settled');
    expect(workingShimmer(toolRowPhase(true, true) === 'running')).toBeUndefined();
  });
});
