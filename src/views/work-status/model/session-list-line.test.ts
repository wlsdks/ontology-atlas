import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { sessionListLine } from './session-list-line';

describe('sessionListLine', () => {
  it('says the read is on, with what is true now once an answer came', () => {
    expect(sessionListLine('pending')).toEqual({ kind: 'on', now: null });
    expect(sessionListLine('read')).toEqual({ kind: 'on', now: 'read' });
    expect(sessionListLine('noSession')).toEqual({ kind: 'on', now: 'noSession' });
  });

  it('keeps each reason a list could not be read apart', () => {
    for (const reason of ['timedOut', 'late', 'failed', 'unknownForm', 'atlasFailed', 'refused'] as const) {
      expect(sessionListLine(reason)).toMatchObject({ kind: 'unreadable', reason });
      expect(en.workStatus.sessions.reason).toHaveProperty(reason);
    }
  });

  it('promises another read of the programs only while Atlas still reads them', () => {
    expect(sessionListLine('refused')).toMatchObject({ next: 'withPrograms' });
    expect(sessionListLine('refused', true)).toMatchObject({ next: 'never' });
    expect(sessionListLine('late', true)).toMatchObject({ next: 'soon' });
  });

  it('takes a computer without Claude Code as a fact, not a failed read', () => {
    expect(sessionListLine('notFound')).toEqual({ kind: 'absent' });
  });

  it('says off only when the person switched it off, and nothing where the read never runs', () => {
    expect(sessionListLine('off')).toEqual({ kind: 'off' });
    expect(sessionListLine('unsupported')).toEqual({ kind: 'hidden' });
  });
});
