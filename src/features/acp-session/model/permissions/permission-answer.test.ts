import { describe, expect, it } from 'vitest';

import { permissionOutcome } from './permission-answer';

const OPTIONS = [
  { optionId: 'allow_always', kind: 'allow_always', name: 'Always' },
  { optionId: 'allow', kind: 'allow_once', name: 'Allow' },
  { optionId: 'reject', kind: 'reject_once', name: 'Deny' },
];

describe('the answer written back to the agent', () => {
  it('selects the person\'s choice when it is an option of that request', () => {
    expect(permissionOutcome(OPTIONS, 'allow')).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } });
  });

  it('rejects when nobody answered, the answer is empty, or it names an option of another request', () => {
    const rejected = { outcome: { outcome: 'selected', optionId: 'reject' } };
    expect(permissionOutcome(OPTIONS, null)).toEqual(rejected);
    expect(permissionOutcome(OPTIONS, '')).toEqual(rejected);
    expect(permissionOutcome(OPTIONS, 'stale-option')).toEqual(rejected);
  });

  it('answers cancelled when there is not even a reject option, so no one waits forever', () => {
    expect(permissionOutcome([OPTIONS[1]], null)).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(permissionOutcome([], 'allow')).toEqual({ outcome: { outcome: 'cancelled' } });
  });
});
