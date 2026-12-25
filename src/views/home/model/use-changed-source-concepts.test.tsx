import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';

const walk = vi.hoisted(() => ({ evidence: {} as object }));
vi.mock('@/features/vault-ontology', () => ({ useMapEvidenceStates: () => walk.evidence }));
const { useChangedSourceConcepts } = await import('./use-changed-source-concepts');

const nodes = [{ id: 'capability:pay', kind: 'capability', evidenceIds: ['capabilities/pay'], agentSlug: 'capabilities/pay' }] as unknown as KnowledgeGraphNode[];
const changed = (stale: string[], untold: string[], availability = 'measured') => {
  walk.evidence = { availability, stalePaths: new Map(stale.map((id) => [id, {}])), untold: new Map(untold.map((id) => [id, {}])) };
  return renderHook(() => useChangedSourceConcepts(nodes)).result.current;
};

it('gives the chat an empty list only when every concept could be compared', () => {
  expect(changed([], [])).toEqual([]);
  expect(changed([], ['capability:pay'])).toBeNull();
  expect(changed(['capability:pay'], ['capability:ship'])).toEqual(['capabilities/pay']);
  expect(changed([], [], 'unreadable')).toBeNull();
});
