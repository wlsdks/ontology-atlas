import { describe, expect, it } from 'vitest';

import { sessionOf } from './monitor.fixture';
import { isInMainCheckout, mapOfRepository, platformOf, waitingSessions } from './use-monitor';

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

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

describe('platformOf', () => {
  it.each([
    [MAC, 'macos'],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15', 'linux'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'windows'],
  ] as const)('is told by the computer itself before the first read: %s', (userAgent, platform) => {
    expect(platformOf(null, userAgent)).toBe(platform);
  });

  const known = { kind: 'known' } as const;
  const none = { kind: 'unknown', why: 'no-source' } as const;
  it.each([
    [{ agentProcessesRead: known, loadRead: known }, 'macos'],
    [{ agentProcessesRead: known, loadRead: none }, 'linux'],
    [{ agentProcessesRead: none, loadRead: none }, 'windows'],
    [{ agentProcessesRead: { kind: 'unknown', why: 'refused' }, loadRead: known }, 'macos'],
    [{ agentProcessesRead: { kind: 'unknown', why: 'refused' }, loadRead: none }, 'linux'],
    [{ agentProcessesRead: { kind: 'unknown', why: 'late' }, loadRead: known }, 'macos'],
    [{ agentProcessesRead: { kind: 'unknown', why: 'failed' }, loadRead: known }, 'macos'],
    [{ agentProcessesRead: { kind: 'unknown', why: 'stopped' }, loadRead: known }, 'macos'],
  ] as const)('%j is %s', (snapshot, platform) => {
    expect(platformOf(snapshot, MAC)).toBe(platform);
  });
});

describe('mapOfRepository', () => {
  it('knows a map inside a worktree from one of another folder', () => {
    expect(mapOfRepository(null, null, ['/sample/repo'])).toBe('none');
    expect(mapOfRepository('/sample/repo/docs/map', null, ['/sample/repo/'])).toBe('same');
    expect(mapOfRepository('/sample/repo-two', null, ['/sample/repo'])).toBe('other');
    expect(mapOfRepository('/sample/maps', '/sample/repo/app', ['/sample/repo'])).toBe('same');
  });
});

describe('isInMainCheckout', () => {
  it('is the open folder in the main checkout, not in a worktree that stands inside it', () => {
    const worktrees = [{ path: '/sample/repo/', mainCheckout: true }, { path: '/sample/repo/.claude/worktrees/a', mainCheckout: false }];
    expect(isInMainCheckout('/sample/repo', worktrees)).toBe(true);
    expect(isInMainCheckout('/sample/repo/docs/map', worktrees)).toBe(true);
    expect(isInMainCheckout('/sample/repo/.claude/worktrees/a/docs', worktrees)).toBe(false);
    expect(isInMainCheckout('/sample/repo-two', worktrees)).toBe(false);
    expect(isInMainCheckout(null, worktrees)).toBe(false);
  });
});
