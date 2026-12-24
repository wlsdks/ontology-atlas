import { describe, expect, it } from 'vitest';

import { toolRowPhase } from './working-ink';

describe('working ink', () => {
  it('stills a call that waits on the person, and only a call still open can wait', () => {
    expect(toolRowPhase(true, false)).toBe('running');
    expect(toolRowPhase(true, true)).toBe('awaiting');
    expect(toolRowPhase(false, true)).toBe('settled');
    expect(toolRowPhase(false, false)).toBe('settled');
  });
});
