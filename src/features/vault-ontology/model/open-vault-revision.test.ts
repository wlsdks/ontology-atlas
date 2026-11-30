import { describe, expect, it } from 'vitest';
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { graphSnapshotOf } from './open-vault-revision';

function node(input: Partial<KnowledgeGraphNode> & { id: string; title: string; kind: string }): KnowledgeGraphNode {
  return { projectIds: [], evidenceIds: [], lastApprovedAt: new Date(0), lastApprovedBy: 'test', ...input };
}

function edge(from: string, to: string, type: string): KnowledgeGraphEdge {
  return { id: `${from}-${to}`, from, to, type, projectIds: [], evidenceIds: [], lastApprovedAt: new Date(0), lastApprovedBy: 'test' };
}

describe('graphSnapshotOf', () => {
  it('lists the title first, then the display and locale names, and indexes projects and relations by position', () => {
    const snapshot = graphSnapshotOf({
      nodes: [
        node({ id: 'project:shop', title: 'Shop', kind: 'project' }),
        node({
          id: 'capability:order',
          title: 'Order',
          kind: 'capability',
          display: 'Orders',
          displayLocales: { ko: '주문', en: 'Order' },
          summary: 'Takes orders',
          projectIds: ['shop'],
        }),
        node({ id: 'concept:x', title: 'X', kind: 'concept' }),
      ],
      edges: [edge('project:shop', 'capability:order', 'contains'), edge('capability:order', 'missing', 'uses'), edge('concept:x', 'project:shop', 'mentions')],
    });
    expect(snapshot.nodeNames[1]).toEqual(['Order', 'Orders', '주문', 'Order']);
    expect(snapshot.nodeKinds).toEqual(['project', 'capability', 'other']);
    expect(snapshot.nodeSummaries).toEqual(['', 'Takes orders', '']);
    expect(snapshot.projectIds).toEqual(['shop']);
    expect(snapshot.nodeProjects).toEqual([[], [0], []]);
    expect([snapshot.relationFrom, snapshot.relationTo, snapshot.relationKinds]).toEqual([[0, 2], [1, 0], ['contains', 'other']]);
  });
});
