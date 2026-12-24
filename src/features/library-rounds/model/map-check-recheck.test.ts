import { describe, expect, it } from 'vitest';

import type { KeptMapCheckFinding, MapCheckReading } from '@/entities/library-round';

import { selectMapCheckRecheck } from './map-check-recheck';

const found = (conceptId: string, rule: KeptMapCheckFinding['rule'], path: string, isNew = false): KeptMapCheckFinding => ({
  conceptId, rule, path, date: '2026-11-02T00:00:00Z', daysBehind: rule === 'descriptionBehind' ? 19 : null, isNew,
});
const readingOf = (findings: KeptMapCheckFinding[]): MapCheckReading => ({
  status: 'ok',
  check: {
    id: 'm1', endedAt: '2026-12-17T03:00:02.000Z', branch: 'main', otherBranch: null, concepts: 87, compared: 84, notDated: 3, leftOut: [], partlyListed: true,
    hasCode: true, totalFindings: findings.length, tooMany: false, isFirst: false, newKnown: true, findings,
  },
});

describe('what the last finished check adds to To recheck', () => {
  it('groups by concept the files its text names and the descriptions that fell behind, with what is new', () => {
    expect(selectMapCheckRecheck(readingOf([
      found('elements/memory', 'namesGoneFile', 'src/a.ts'),
      found('capabilities/pay', 'codeChanged', 'src/pay.ts', true),
      found('elements/memory', 'namesGoneFile', 'src/b.ts', true),
      found('domains/shop', 'descriptionBehind', ''),
      found('capabilities/ship', 'citedFileGone', 'src/ship.ts'),
    ]))).toEqual({
      state: 'ready',
      checkedAt: '2026-12-17T03:00:02.000Z',
      notDated: 3,
      partlyListed: true,
      tooMany: false,
      namesGone: [{
        conceptId: 'elements/memory',
        files: [
          { path: 'src/a.ts', deletedAt: '2026-11-02T00:00:00Z', isNew: false },
          { path: 'src/b.ts', deletedAt: '2026-11-02T00:00:00Z', isNew: true },
        ],
        isNew: true,
      }],
      areaBehind: [{ conceptId: 'domains/shop', daysBehind: 19, isNew: false }],
      newlyStale: new Set(['capabilities/pay']),
    });
  });

  it('tells reading, no check and a file that could not be read apart', () => {
    expect([null, { status: 'none' as const }, { status: 'unreadable' as const }, { status: 'newer' as const }].map((reading) => selectMapCheckRecheck(reading).state))
      .toEqual(['reading', 'none', 'failed', 'newer']);
  });
});
