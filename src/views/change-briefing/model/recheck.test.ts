import { describe, expect, it } from 'vitest';
import type { ReviewQueueRow } from '@/shared/lib/open-vault/validation-protocol';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { MapCheckRecheck } from '@/features/library-rounds';
import { buildRecheck } from './recheck';

const node = (id: string, title: string, slug: string | null, extra: Partial<KnowledgeGraphNode> = {}) =>
  ({ id, title, kind: 'capability', projectIds: [], evidenceIds: slug ? [slug] : [], ...extra }) as KnowledgeGraphNode;

const nodes = [
  node('capability:refund', 'Refund', 'capabilities/refund', { display: '환불 처리' }),
  node('capability:closure', 'Account closure', 'capabilities/account-closure'),
  node('capability:checkout', 'Checkout', 'capabilities/checkout'),
];

describe('the folder recheck list', () => {
  it('groups the review queue and code drift by reason, in rank order, under the concept the map names', () => {
    const reviewRows: ReviewQueueRow[] = [
      { slug: 'capabilities/refund', title: 'Refund', reason: 'changed-since-review', reviewedBy: 'dana' },
      { slug: 'capabilities/account-closure', title: 'Account closure', reason: 'raised', note: 'How long do records stay?' },
    ];
    const recheck = buildRecheck({ locale: 'en', nodes, reviewRows, stalePaths: new Map([['capability:checkout', { path: 'src/checkout.ts', gone: false }]]) });
    expect(recheck.groups.map((group) => group.reason)).toEqual(['raised', 'changed-since-review', 'stale']);
    expect(recheck.groups[0].rows[0]).toMatchObject({ nodeId: 'capability:closure', docSlug: 'capabilities/account-closure', note: 'How long do records stay?' });
    expect(recheck.groups[1].rows[0]).toMatchObject({ name: '환불 처리', reviewedBy: 'dana' });
    expect(recheck.groups[2].rows[0]).toMatchObject({ nodeId: 'capability:checkout', path: 'src/checkout.ts', pathGone: false });
    expect(recheck.total).toBe(3);
  });

  it('counts a concept raised and stale once, and keeps a reviewed document that draws no concept', () => {
    const reviewRows: ReviewQueueRow[] = [
      { slug: 'capabilities/checkout', title: 'Checkout', reason: 'raised' },
      { slug: 'notes/loose', title: 'Loose note', reason: 'unverifiable' },
    ];
    const recheck = buildRecheck({ locale: 'en', nodes, reviewRows, stalePaths: new Map([['capability:checkout', { path: 'src/checkout.ts', gone: true }]]) });
    expect(recheck.total).toBe(2);
    const loose = recheck.groups.find((group) => group.reason === 'unverifiable')!.rows[0];
    expect(loose).toMatchObject({ nodeId: null, docSlug: 'notes/loose', name: 'Loose note' });
  });

  it('counts a review only when it came after the code moved or was deleted', () => {
    const checked = (stale: { gone: boolean; changedAt?: string }, day: string, reviewedNow?: ReadonlyMap<string, string | null>) =>
      buildRecheck({
        locale: 'en', nodes, reviewRows: [], reviewedOn: new Map([['capabilities/checkout', day]]), reviewedNow,
        stalePaths: new Map([['capability:checkout', { path: 'src/checkout.ts', ...stale }]]),
      }).groups[0].rows[0].checkedOn;
    const noon = '2026-12-10T12:00:00';
    expect(checked({ gone: true, changedAt: noon }, '2026-12-09')).toBeUndefined();
    expect(checked({ gone: true, changedAt: noon }, '2026-12-10')).toBe('2026-12-10');
    expect(checked({ gone: true }, '2026-12-01')).toBe('2026-12-01');
    expect(checked({ gone: false, changedAt: noon }, '2026-12-10')).toBeUndefined();
    expect(checked({ gone: false, changedAt: noon }, '2026-12-10', new Map([['capabilities/checkout', noon]]))).toBe('2026-12-10');
    expect(checked({ gone: false, changedAt: '2026-12-10T15:00:00' }, '2026-12-10', new Map([['capabilities/checkout', noon]])), 'moved again after the review').toBeUndefined();
    expect(checked({ gone: false, changedAt: noon }, '2026-12-11')).toBe('2026-12-11');
  });

  it('has no groups when nothing waits', () => {
    expect(buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map() })).toEqual({ groups: [], total: 0 });
  });

  const found = (change: Partial<Extract<MapCheckRecheck, { state: 'ready' }>>): MapCheckRecheck => ({
    state: 'ready', checkedAt: '2026-12-17T03:00:02.000Z', notDated: 0, partlyListed: false, tooMany: false, namesGone: [], areaBehind: [], newlyStale: new Set(), ...change,
  });
  const gone = (conceptId: string, isNew = false) => ({ conceptId, isNew, files: [{ path: 'src/old.ts', deletedAt: null, isNew }] });

  it('adds the two groups of the last map check to the list and to its one total, counting a concept once', () => {
    const recheck = buildRecheck({
      locale: 'en',
      nodes,
      reviewRows: [{ slug: 'capabilities/checkout', title: 'Checkout', reason: 'raised' }],
      stalePaths: new Map([['capability:checkout', { path: 'src/checkout.ts', gone: false }]]),
      mapCheck: found({ namesGone: [gone('capabilities/checkout'), gone('capabilities/refund')], areaBehind: [{ conceptId: 'capabilities/account-closure', daysBehind: 19, isNew: false }] }),
    });
    expect(recheck.groups.map((group) => [group.reason, group.rows.length])).toEqual([['raised', 1], ['stale', 1], ['names-gone', 2], ['area-behind', 1]]);
    expect(recheck.groups[2].rows.map((row) => row.name)).toEqual(['Checkout', '환불 처리']);
    expect(recheck.total).toBe(3);
  });

  it('puts what is new since the check before first, in the rows To recheck already had too', () => {
    const recheck = buildRecheck({
      locale: 'en',
      nodes,
      reviewRows: [],
      stalePaths: new Map([['capability:checkout', { path: 'src/checkout.ts', gone: false }], ['capability:refund', { path: 'src/refund.ts', gone: false }]]),
      mapCheck: found({ newlyStale: new Set(['capabilities/refund']), namesGone: [gone('capabilities/account-closure'), gone('capabilities/refund', true)] }),
    });
    expect(recheck.groups.map((group) => group.rows.map((row) => [row.name, row.isNew ?? false]))).toEqual([
      [['환불 처리', true], ['Checkout', false]],
      [['환불 처리', true], ['Account closure', false]],
    ]);
  });

  it('draws no row for a concept removed since the check, and none while the check is unread', () => {
    expect(buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map(), mapCheck: found({ namesGone: [gone('capabilities/removed')] }) })).toEqual({ groups: [], total: 0 });
    for (const state of ['reading', 'none', 'failed'] as const) {
      expect(buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map(), mapCheck: { state } }).total).toBe(0);
    }
  });
});
