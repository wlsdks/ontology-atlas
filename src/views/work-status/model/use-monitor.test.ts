import { describe, expect, it } from 'vitest';

import { sessionOf } from './monitor-fixture';
import { mapOfRepository, platformOf, waitingSessions } from './use-monitor';

const waiting = (number: number, sinceMs: number | null, endedAtMs: number | null = null) =>
  sessionOf(number, {
    group: 'needsYou',
    state: 'waitingAnswer',
    ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', terminal: null, folder: '/sample', question: null, push: null, step: null, sinceMs },
  }, { endedAtMs });

describe('waitingSessions', () => {
  it('puts the longest wait first and one of unknown age last', () => {
    const waits = waitingSessions([sessionOf(1), waiting(2, null), waiting(3, 900), waiting(4, 100), waiting(5, 100)]);
    expect(waits.map(session => session.number)).toEqual([4, 5, 3, 2]);
  });

  it('leaves out a session that ended while it asked', () => {
    expect(waitingSessions([waiting(1, 100, 200)])).toEqual([]);
  });
});

describe('platformOf', () => {
  it.each([
    [undefined, 'pending', 'macos'],
    [{ kind: 'known' }, 'read', 'macos'],
    [{ kind: 'known' }, 'off', 'macos'],
    [{ kind: 'known' }, 'unsupported', 'linux'],
    [{ kind: 'unknown', why: 'no-source' }, 'pending', 'windows'],
    [{ kind: 'unknown', why: 'no-source' }, 'unsupported', 'windows'],
  ] as const)('programs %j with load %s is %s', (programs, load, platform) => {
    expect(platformOf(programs, load)).toBe(platform);
  });
});

describe('mapOfRepository', () => {
  it('knows a map inside a worktree from one of another folder', () => {
    expect(mapOfRepository(null, ['/sample/repo'])).toBe('none');
    expect(mapOfRepository('/sample/repo/docs/map', ['/sample/repo/'])).toBe('same');
    expect(mapOfRepository('/sample/repo-two', ['/sample/repo'])).toBe('other');
  });
});
