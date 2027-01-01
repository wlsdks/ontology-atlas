import { describe, expect, it } from 'vitest';

import { draftOf, labelFromEmail, NEW_DRAFT, typedOf } from './account-draft';

const FILLED = { name: 'Kim', host: 'github.com' };

describe('an account as it is typed', () => {
  it('takes its label from the email', () => {
    expect(labelFromEmail('kim@work.example')).toBe('Work');
    expect(labelFromEmail('kim@gmail.com')).toBe('kim');
    expect(labelFromEmail('kim@')).toBe('');
  });

  it('needs the email alone', () => {
    expect(typedOf(NEW_DRAFT, FILLED)).toBeNull();
    expect(typedOf({ ...NEW_DRAFT, email: ' kim@work.example ' }, FILLED)).toEqual({ id: null, label: 'Work', name: 'Kim', email: 'kim@work.example', signsIn: { kind: 'computer' } });
  });

  it('waits for what its way of signing in needs', () => {
    const draft = { ...NEW_DRAFT, email: 'kim@work.example' };
    expect(typedOf({ ...draft, by: 'key' }, FILLED)).toBeNull();
    expect(typedOf({ ...draft, by: 'saved' }, FILLED)).toBeNull();
    expect(typedOf({ ...draft, by: 'saved', user: 'kim-work' }, FILLED)?.signsIn).toEqual({ kind: 'saved', user: 'kim-work', host: 'github.com' });
  });

  it('keeps an account as it is until a field is changed', () => {
    const row = { id: 'a', label: 'Work', name: 'Kim', email: 'kim@work.example', signsIn: { kind: 'key' as const, path: '/keys/work', file: 'usable' as const }, fromRepository: false };
    expect(typedOf(draftOf(row), FILLED)).toEqual({ id: 'a', label: 'Work', name: 'Kim', email: 'kim@work.example', signsIn: { kind: 'key', path: '/keys/work' } });
  });
});
