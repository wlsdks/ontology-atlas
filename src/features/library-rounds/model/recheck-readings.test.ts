import { describe, expect, it } from 'vitest';

import type { RecheckConcept, RoundPassEntry } from '@/entities/library-round';

import { RECHECK_HANDOVER_ROUND, handoverPassId, latestHandover, readingsOf } from './recheck-readings';

const concept = (slug: string, outcome: RecheckConcept['outcome'], more: Partial<RecheckConcept> = {}) => ({ slug, path: `${slug}.md`, outcome, files: [], basis: `basis of ${slug}`, ...more }) as unknown as RecheckConcept;
const run = (id: string, concepts: RecheckConcept[], more: object = {}) => ({ id, roundId: RECHECK_HANDOVER_ROUND, endedAt: '2026-12-31T00:00:00Z', outcome: 'rechecked', recheck: { concepts, ...more } }) as unknown as RoundPassEntry;

describe('what agents said, from the run history', () => {
  it('is the last answer to each concept, whichever run gave it', () => {
    const readings = readingsOf([run('a-1', [concept('pay', 'outdated'), concept('ship', 'left', { leftReason: 'cannot-tell' })]), run('b-1', [concept('pay', 'accurate')])]);
    expect([...readings.values()].map(({ runId, concept: { slug, outcome } }) => `${runId} ${slug} ${outcome}`)).toEqual(['b-1 pay accurate', 'a-1 ship left']);
  });

  it('holds no answer the agent never gave', () => {
    expect(readingsOf([run('a-1', [concept('pay', 'left', { leftReason: 'no-answer' })])]).size).toBe(0);
  });

  it('is taken back by the undo of its own run alone', () => {
    const undo = run('u', [], { undoOf: 'a-1', undone: ['pay.md'] });
    expect(readingsOf([run('a-1', [concept('pay', 'accurate'), concept('ship', 'accurate')]), undo]).get('pay')?.isTakenBack).toBe(true);
    expect(readingsOf([run('a-1', [concept('pay', 'accurate')]), run('b-1', [concept('pay', 'accurate')]), undo]).get('pay')?.isTakenBack).toBe(false);
  });
});

describe('latestHandover', () => {
  it('holds every run of the handover started last, and none of a schedule', () => {
    const scheduled = { ...run('s-1', []), roundId: 'nightly' };
    const entries = [run(handoverPassId('old', 1), []), run(handoverPassId('new', 1), []), scheduled, run(handoverPassId('new', 2), [])];
    expect(latestHandover(entries).map(({ id }) => id)).toEqual(['new-1', 'new-2']);
    expect(latestHandover([scheduled])).toEqual([]);
  });
});
