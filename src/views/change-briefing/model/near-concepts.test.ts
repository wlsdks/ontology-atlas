import { describe, expect, it } from 'vitest';
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { nearConcepts } from './near-concepts';

const node = (id: string, kind: string, more: Partial<KnowledgeGraphNode> = {}) => ({ id, kind, title: id, projectIds: [], evidenceIds: [id], lastApprovedAt: new Date(0), lastApprovedBy: '', ...more }) as KnowledgeGraphNode;
const edge = (from: string, type: string, to: string) => ({ id: `${from}>${to}`, from, to, type }) as KnowledgeGraphEdge;
const capabilities = (domain: string, count: number) => Array.from({ length: count }, (_, at) => `${domain}-${at}`);

/** Accounts holds `close`, which needs `lookup` in Orders; `pay` in Billing needs `close`; Stock stands apart. */
const nodes = [
  node('shop', 'project'),
  ...['accounts', 'orders', 'billing', 'stock'].map((id) => node(id, 'domain')),
  ...['close', 'login', 'lookup', 'cart', 'pay', 'count'].map((id) => node(id, 'capability')),
  node('record', 'element'), node('form', 'element'),
];
const edges = [
  ...['accounts', 'orders', 'billing', 'stock'].map((id) => edge('shop', 'contains', id)),
  edge('accounts', 'contains', 'close'), edge('accounts', 'contains', 'login'), edge('orders', 'contains', 'lookup'), edge('orders', 'contains', 'cart'),
  edge('billing', 'contains', 'pay'), edge('stock', 'contains', 'count'), edge('orders', 'contains', 'record'), edge('close', 'contains', 'form'),
  edge('close', 'depends_on', 'lookup'), edge('pay', 'depends_on', 'close'),
];
const idsOf = (near: ReturnType<typeof nearConcepts>) => near?.nodes.map(({ id }) => id).sort();

describe('nearConcepts', () => {
  it('takes the domain with its capabilities, and both ends of every relation with theirs', () => {
    const near = nearConcepts({ nodes, edges }, 'close');
    expect(idsOf(near)).toEqual(['accounts', 'billing', 'cart', 'close', 'login', 'lookup', 'orders', 'pay']);
    const drawn = new Set(idsOf(near));
    expect(near!.edges.every(({ from, to }) => drawn.has(from) && drawn.has(to))).toBe(true);
  });

  it('draws a related element with the domain it is in, and no other element', () => {
    expect(idsOf(nearConcepts({ nodes, edges: [...edges, edge('close', 'relates', 'record')] }, 'close'))).toEqual(['accounts', 'billing', 'cart', 'close', 'login', 'lookup', 'orders', 'pay', 'record']);
  });

  it('keeps what is related and leaves the neighbours out where they are too many to name', () => {
    const many = capabilities('orders', 60);
    const near = nearConcepts({ nodes: [...nodes, ...many.map((id) => node(id, 'capability'))], edges: [...edges, ...many.map((id) => edge('orders', 'contains', id))] }, 'close');
    expect(idsOf(near)).toEqual(['accounts', 'billing', 'close', 'lookup', 'orders', 'pay']);
  });

  it('is nothing for a concept outside every domain, or one with nothing beside it', () => {
    expect(nearConcepts({ nodes, edges }, 'shop')).toBeNull();
    expect(nearConcepts({ nodes: [...nodes, node('loose', 'capability')], edges }, 'loose')).toBeNull();
    expect(nearConcepts({ nodes, edges }, 'count')).toBeNull();
    expect(nearConcepts({ nodes, edges }, 'gone')).toBeNull();
  });

  it('leaves out a concept with no document to read', () => {
    expect(idsOf(nearConcepts({ nodes: nodes.map((each) => (each.id === 'cart' ? { ...each, hasOwnDocument: false } : each)), edges }, 'close'))).not.toContain('cart');
  });

  it('ends on a folder whose concepts hold each other in a ring', () => {
    expect(nearConcepts({ nodes, edges: [edge('close', 'contains', 'login'), edge('login', 'contains', 'close')] }, 'close')).toBeNull();
  });
});
