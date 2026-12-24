import { describe, expect, it } from 'vitest';
import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';
import { briefingStatus, digestPartialCount, isReadFailure, needsSourceChoice, releaseStatus } from './briefing-status';

const read = (status: ChangeBriefing['status'], commits = 0) => ({ root: '/repo', hasRange: true, error: false, loading: false, data: { status, commits: Array.from({ length: commits }) } as unknown as ChangeBriefing });

describe('releaseStatus', () => {
  const reading = (extra: object) => ({ list: { status: 'measured', tags: [{}] }, listError: false, span: null, spanError: false, walkFailed: null, ...extra }) as unknown as Parameters<typeof releaseStatus>[1];
  it.each([
    ['the list is still read', { list: null }, 'loading'],
    ['the list failed', { list: null, listError: true }, 'readError'],
    ['its changes are still counted', {}, 'loading'],
    ['no release exists', { list: { status: 'measured', tags: [] } }, 'noTags'],
    ['nothing was committed', { list: { status: 'no-commits', tags: [] } }, 'noCommits'],
    ['no folder is connected', { list: { status: 'no-source', tags: [] } }, 'noSource'],
    ['the folder is not granted', { list: { status: 'ungranted', tags: [] } }, 'sourceUngranted'],
    ['counting stopped on a moved repository', { walkFailed: 'stale' }, 'stale'],
    ['the folder is unreadable', { list: { status: 'unreadable', tags: [] } }, 'sourceUnavailable'],
    ['the chosen release failed', { spanError: true }, 'readError'],
    ['the chosen release holds commits', { span: { status: 'measured', commits: [{}] } }, null],
    ['the chosen release holds none', { span: { status: 'measured', commits: [] } }, 'empty'],
  ] as const)('answers by release when %s', (_, extra, expected) => {
    expect(releaseStatus('/repo', reading(extra))).toBe(expected);
  });
});

describe('briefingStatus', () => {
  it.each([
    ['no-source', 'noSource'],
    ['ungranted', 'sourceUngranted'],
    ['ungranted-newer', 'sourceUngrantedNewer'],
    ['unreadable', 'sourceUnavailable'],
    ['git-refused', 'gitRefused'],
    ['not-repository', 'notRepository'],
    ['no-commits', 'noCommits'],
    ['stale', 'stale'],
  ] as const)('names a %s read by its own cause', (status, expected) => {
    expect(briefingStatus(read(status))).toBe(expected);
  });

  it('shows commits, and calls a measured period without any empty', () => {
    expect(briefingStatus(read('measured', 2))).toBeNull();
    expect(briefingStatus(read('measured'))).toBe('empty');
    expect(briefingStatus(read('partial'))).toBeNull();
  });

  it('offers the folder choice only for a missing, ungranted or unreadable code folder', () => {
    expect(needsSourceChoice('noSource')).toBe(true);
    expect(needsSourceChoice('sourceUngranted')).toBe(true);
    expect(needsSourceChoice('sourceUngrantedNewer')).toBe(true);
    expect(needsSourceChoice('notRepository')).toBe(true);
    expect(needsSourceChoice('gitRefused')).toBe(false);
  });
});

describe('digestPartialCount', () => {
  const partial = (partialReasons: string[], commits = 20) => ({ ...read('partial', commits).data, partialReasons });
  it('counts the newest changes a commit or byte limit kept, and says limited for another cause', () => {
    expect(digestPartialCount(partial(['commit-limit']))).toBe(20);
    expect(digestPartialCount(partial(['byte-limit'], 7))).toBe(7);
    expect(digestPartialCount(partial(['rename-limit']))).toBe('limited');
  });

  it('says nothing of a complete read or no read', () => {
    expect(digestPartialCount({ ...read('measured', 3).data, partialReasons: [] })).toBeNull();
    expect(digestPartialCount(null)).toBeNull();
  });
});

describe('isReadFailure', () => {
  it('takes the reads that were attempted and failed, never a missing source or an empty answer', () => {
    expect(['readError', 'stale', 'sourceUnavailable'].every(status => isReadFailure(status as never))).toBe(true);
    expect(['noSource', 'sourceUngranted', 'invalidRange', 'empty', 'loading', null].some(status => isReadFailure(status as never))).toBe(false);
  });
});
