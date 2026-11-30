import { describe, expect, it } from 'vitest';
import type { PullDescription, PullDescriptions } from '@/shared/lib/git/tauri-change-briefing';
import { isSavedReportWarning, pullCooldownActive, savedReadKey, savedReportKey, settlePullRead } from './pull-read';

const NOW_MS = Date.parse('2026-10-25T12:00:00Z');
const pr: PullDescription = { number: 2925, title: 'Keep map navigation readable', body: 'body', url: 'https://github.com/owner/repo/pull/2925', updatedAt: '2026-10-25T00:00:00Z', fetchedAt: '2026-10-25T01:00:00Z', digest: 'e'.repeat(64), integration: 'c'.repeat(40), copyKind: 'fresh' };
const read = (patch: Partial<PullDescriptions>): PullDescriptions => ({ status: 'measured', repository: 'owner/repo', descriptions: [pr], unchecked: 0, uncheckedCommits: [], unlinked: 0, ...patch });
const unchecked = { descriptions: [], unchecked: 2, uncheckedCommits: ['c'.repeat(40), 'd'.repeat(40)] };

/** The answers Rust gives for each way a GitHub read fails, as the bridge carries them. */
const FAILED_READS = {
  unavailable: read({ status: 'unavailable', ...unchecked }),
  'rate-limited': read({ status: 'unavailable', ...unchecked, failure: { kind: 'rate-limited', retryAt: new Date(NOW_MS + 60_000).toISOString() } }),
  'partial-failed': read({ status: 'partial', ...unchecked, failure: { kind: 'unavailable', retryAt: null } }),
} as const;

describe('settlePullRead', () => {
  it.each(Object.entries(FAILED_READS))('keeps the collected descriptions when a refresh comes back %s', (_kind, value) => {
    expect(settlePullRead(value, { hadDescriptions: true, clearedDuringRead: false }).shown).toBeNull();
  });

  it.each(Object.entries(FAILED_READS))('shows a first read that comes back %s, so the page can say what is missing', (_kind, value) => {
    expect(settlePullRead(value, { hadDescriptions: false, clearedDuringRead: false }).shown).toBe(value);
  });

  it('keeps only a rate limit as the failure that holds the read button', () => {
    const settle = (value: PullDescriptions) => settlePullRead(value, { hadDescriptions: true, clearedDuringRead: false }).rateLimit;
    expect(settle(FAILED_READS['rate-limited'])).toEqual(FAILED_READS['rate-limited'].failure);
    expect(settle(FAILED_READS['partial-failed'])).toBeNull();
    expect(settle(FAILED_READS.unavailable)).toBeNull();
  });

  it('replaces the collected descriptions with a measured empty answer', () => {
    const empty = read({ descriptions: [] });
    expect(settlePullRead(empty, { hadDescriptions: true, clearedDuringRead: false }).shown).toBe(empty);
  });

  it('holds an answer that lands after the saved copies were cleared for this session only', () => {
    const value = read({ saved: { status: 'saved', saved: 1, unsaved: 0, evicted: 0 } });
    const { shown } = settlePullRead(value, { hadDescriptions: false, clearedDuringRead: true });
    expect(shown?.descriptions.map(each => each.copyKind)).toEqual(['session']);
    expect(shown?.saved).toEqual({ status: 'unchanged', saved: 0, unsaved: 0, evicted: 0 });
  });
});

describe('pullCooldownActive', () => {
  it('holds the read button until the time GitHub named, and not for an unknown time', () => {
    const failure = FAILED_READS['rate-limited'].failure!;
    expect(pullCooldownActive(failure, NOW_MS)).toBe(true);
    expect(pullCooldownActive(failure, NOW_MS + 61_000)).toBe(false);
    expect(pullCooldownActive({ kind: 'rate-limited', retryAt: null }, NOW_MS)).toBe(false);
    expect(pullCooldownActive(null, NOW_MS)).toBe(false);
  });
});

describe('saved copies of PR descriptions', () => {
  it('says why saved copies could not be opened, that there are none, or nothing', () => {
    expect(savedReadKey({ status: 'unavailable', pulls: null, omitted: 0, ignored: 0 })).toBe('prSavedUnavailable');
    expect(savedReadKey({ status: 'unsupported', pulls: null, omitted: 0, ignored: 0 })).toBe('prSavedUnsupported');
    expect(savedReadKey({ status: 'ready', pulls: null, omitted: 0, ignored: 0 })).toBe('prSavedNone');
    expect(savedReadKey({ status: 'ready', pulls: read({}), omitted: 0, ignored: 0 })).toBeNull();
  });

  it.each([
    ['saved', 'prSavedUpdated', false],
    ['unavailable', 'prSaveFailed', true],
    ['unsupported', 'prSavedUnsupported', true],
    ['superseded', 'prSaveSuperseded', true],
    ['unchanged', null, false],
  ] as const)('reports a %s save as %s, warning only when the copies were not kept', (status, key, warning) => {
    expect(savedReportKey(status)).toBe(key);
    expect(isSavedReportWarning(status)).toBe(warning);
  });
});
