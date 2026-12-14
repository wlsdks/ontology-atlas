import { describe, expect, it } from 'vitest';
import type { ReviewQueueRow } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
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
    const recheck = buildRecheck({ nodes, reviewRows, stalePaths: new Map([['capability:checkout', { path: 'src/checkout.ts', gone: false }]]) });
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
    const recheck = buildRecheck({ nodes, reviewRows, stalePaths: new Map([['capability:checkout', { path: 'src/checkout.ts', gone: true }]]) });
    expect(recheck.total).toBe(2);
    const loose = recheck.groups.find((group) => group.reason === 'unverifiable')!.rows[0];
    expect(loose).toMatchObject({ nodeId: null, docSlug: 'notes/loose', name: 'Loose note' });
  });

  it('has no groups when nothing waits', () => {
    expect(buildRecheck({ nodes, reviewRows: [], stalePaths: new Map() })).toEqual({ groups: [], total: 0 });
  });
});
