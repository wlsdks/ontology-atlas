import { describe, expect, it } from 'vitest';

import { mismatchKey } from './use-account-mismatch';

const KIM = { name: 'Kim', email: 'kim@work.example' };

describe('mismatchKey', () => {
  it('names whose commit it would be, and the sign-in only where the commit is right', () => {
    const next = (name: string | null, email: string | null) => mismatchKey(KIM, { ...KIM, name, email } as Parameters<typeof mismatchKey>[1]);
    expect(next('Mina', 'mina@home.example')).toBe('mismatch');
    expect(next('Kim', 'kim@home.example')).toBe('mismatch');
    expect(next(null, null)).toBe('mismatch');
    expect(next('Kim', 'kim@work.example')).toBe('mismatchSignIn');
  });
});
