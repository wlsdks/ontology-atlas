import { describe, expect, it } from 'vitest';

import type { RecheckConcept, RoundPassEntry } from '@/entities/library-round';
import { RECHECK_HANDOVER_ROUND, recheckBasis } from '@/features/library-rounds';
import type { StaleNote } from '@/shared/lib/open-vault/evidence-protocol';

import { standingReadings } from './use-agent-readings';

const NOW = Date.parse('2026-12-31T00:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const MOVED = [{ path: 'src/pay.ts', commit: 'c2' }];
const note = (slug: string, commit = 'c1') => ({ slug, commit, moved: MOVED }) as unknown as StaleNote;
const concept = (slug: string, outcome: RecheckConcept['outcome'], more: Partial<RecheckConcept> = {}) => ({ slug, path: `${slug}.md`, outcome, files: ['src/pay.ts'], basis: recheckBasis('c1', MOVED), ...more }) as RecheckConcept;
const run = (id: string, concepts: RecheckConcept[], more: object = {}, endedAt = new Date(NOW - DAY_MS).toISOString()) => ({ id, roundId: RECHECK_HANDOVER_ROUND, endedAt, outcome: 'rechecked', recheck: { concepts }, ...more }) as unknown as RoundPassEntry;
const notes = (...stale: StaleNote[]) => new Map(stale.map((each) => [each.slug, each]));

describe('standingReadings', () => {
  it('stands beside a question only while document and code are the ones it was made of', () => {
    const passes = [run('a-1', [concept('pay', 'outdated')])];
    expect([...standingReadings(passes, notes(note('pay')), NOW).byDocument.keys()]).toEqual(['pay.md']);
    expect(standingReadings(passes, notes(note('pay', 'c9')), NOW).byDocument.size).toBe(0);
    expect(standingReadings(passes, notes(), NOW).byDocument.size).toBe(0);
  });

  it('lists what every handover of the last days confirmed, while nothing asks about it again', () => {
    const passes = [run('old-1', [concept('ship', 'accurate')]), run('new-1', [concept('pay', 'accurate')]), run('new-2', [concept('fee', 'accurate'), concept('gift', 'outdated')])];
    const slugs = (stale: ReturnType<typeof notes>, now = NOW) => standingReadings(passes, stale, now).confirmed.map(({ concept: { slug } }) => slug);
    expect(slugs(notes())).toEqual(['ship', 'pay', 'fee']);
    expect(slugs(notes(note('pay')))).toEqual(['ship', 'fee']);
    expect(slugs(notes(), NOW + 7 * DAY_MS)).toEqual([]);
  });

  it('lists none a person took back', () => {
    const undo = run('u-1', [], { roundId: RECHECK_HANDOVER_ROUND, recheck: { concepts: [], undoOf: 'a-1', undone: ['pay.md'] } });
    expect(standingReadings([run('a-1', [concept('pay', 'accurate')]), undo], notes(), NOW).confirmed).toEqual([]);
  });

  it('tells of a handover cut short, and of none after one that ended whole', () => {
    const failed = run('a-2', [], { outcome: 'failed' });
    expect(standingReadings([run('a-1', []), failed], notes(), NOW).cutShort?.id).toBe('a-2');
    // Rust tells a field the line does not hold as null.
    for (const recheck of [{ concepts: [] }, { concepts: [], hold: null, skippedUncommitted: 0 }]) {
      expect(standingReadings([failed, run('b-1', [], { recheck })], notes(), NOW).cutShort).toBeNull();
    }
  });

  it('tells of one stopped while a second agent read, and of one that passed a document over', () => {
    const passedOver = run('a-1', [], { recheck: { concepts: [], skippedUncommitted: 1 } });
    for (const last of [run('a-1', [], { note: 'stopped' }), passedOver]) {
      expect(standingReadings([last], notes(), NOW)).toMatchObject({ cutShort: { id: 'a-1' }, leavesUnread: true });
    }
  });

  it('keeps the unread apart while its last run left some waiting', () => {
    const waiting = (count: number) => standingReadings([run('a-1', [], { recheck: { concepts: [], waiting: count } })], notes(), NOW).leavesUnread;
    expect([waiting(3), waiting(0)]).toEqual([true, false]);
  });

  it('counts what the last run read, while it left some waiting and was not cut short', () => {
    const after = (recheck: object, more: object = {}) => standingReadings([run('a', [], { recheck: { concepts: [concept('pay', 'accurate'), concept('fee', 'left', { leftReason: 'no-answer' })], ...recheck }, ...more })], notes(), NOW).readSoFar;
    expect([after({ waiting: 3 }), after({ waiting: 0 }), after({ waiting: 3 }, { note: 'stopped' })]).toEqual([1, null, null]);
  });
});
