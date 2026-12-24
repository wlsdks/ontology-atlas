import { describe, expect, it } from 'vitest';

import { recheckCommitMessage, recheckUndoMessage } from '@/views/library/lib/rounds/recheck-pass';

import { isAtlasCommit, mergedWork } from './atlas-commits';
import { stillTrueMessage, stillTrueUndoMessage } from './recheck-settle';

const PATHS = ['docs/map/capabilities/refund.md'];
const commit = (subject: string, paths = PATHS) => ({ hash: subject, subject, committedAt: '2026-12-24T10:00:00Z', paths });
const subjectOf = (message: string) => message.split('\n')[0]!;

describe('commits Atlas makes itself', () => {
  const accurate = (slug: string) => ({ slug, title: slug, outcome: 'accurate' as const });
  it.each([
    ['a mark', stillTrueMessage(['a'])],
    ['marks', stillTrueMessage(['a', 'b'])],
    ['the undo of a mark', stillTrueUndoMessage(['a'])],
    ['an automation’s recheck', recheckCommitMessage([accurate('a'), accurate('b')] as Parameters<typeof recheckCommitMessage>[0])],
    ['its undo', recheckUndoMessage(['a', 'b'])],
  ])('are known by the subject Atlas wrote: %s', (_, message) => {
    expect(isAtlasCommit(commit(subjectOf(message)))).toBe(true);
  });

  it('are never a person’s documentation commit, nor one that changed code', () => {
    expect(isAtlasCommit(commit('docs: mark the refund rule'))).toBe(false);
    expect(isAtlasCommit(commit('docs: recheck 2 concepts against the code and rewrite them'))).toBe(false);
    expect(isAtlasCommit(commit(subjectOf(stillTrueMessage(['a'])), [...PATHS, 'src/refund.ts']))).toBe(false);
  });

  it('are left out of the work, and all else keeps its order', () => {
    const work = [commit('feat: refunds'), commit('docs: refund words')];
    expect(mergedWork([work[0]!, commit(subjectOf(stillTrueMessage(['a']))), work[1]!])).toEqual(work);
    expect(mergedWork(work)).toBe(work);
  });
});
