import { describe, expect, it } from 'vitest';
import { derivationToInsight } from './use-ontology-insight';
import type { VaultOntologyDerivation } from '@/entities/docs-vault';
import { savedFolderOfDocs, type WrittenNote } from '@/tests/helpers/ontology-through-rust';

describe('derivationToInsight', () => {
  it('promotes frontmatter-derived edge source slugs into relation evidence ids', () => {
    const insight = derivationToInsight({
      nodes: [
        {
          id: 'domain:views',
          title: 'Views',
          display: 'Views',
          kind: 'domain',
          hasOwnDocument: true,
          source: 'frontmatter',
          sourceSlug: 'domains/views',
        },
        {
          id: 'capability:topology-map',
          title: 'Topology Map',
          display: 'Topology Map',
          kind: 'capability',
          hasOwnDocument: true,
          source: 'frontmatter',
          sourceSlug: 'capabilities/topology-map',
        },
      ],
      edges: [
        {
          id: 'domain:views--contains-->capability:topology-map',
          from: 'domain:views',
          to: 'capability:topology-map',
          type: 'contains',
          source: 'frontmatter',
          sourceSlug: 'capabilities/topology-map',
        },
      ],
      sourceConceptCount: 2,
      sourceKindCounts: { domain: 1, capability: 1 },
      warnings: [],
    } satisfies VaultOntologyDerivation);

    expect(insight.edges).toHaveLength(1);
    expect(insight.edges[0]?.evidenceIds).toEqual([
      'capabilities/topology-map',
    ]);
  });

  // Both node kinds share `evidenceIds[0]`, so the own-document flag must reach the node.
  it('carries whether a concept has its own document onto the graph node', () => {
    const insight = derivationToInsight({
      nodes: [
        {
          id: 'capability:frontmatter-to-ontology',
          title: 'Frontmatter to Ontology',
          display: 'Frontmatter to Ontology',
          kind: 'capability',
          hasOwnDocument: true,
          source: 'frontmatter',
          sourceSlug: 'capabilities/frontmatter-to-ontology',
        },
        {
          id: 'element:derive-ontology-from-vault',
          title: 'Derive Ontology From Vault',
          display: 'Derive Ontology From Vault',
          kind: 'element',
          hasOwnDocument: false,
          source: 'frontmatter',
          sourceSlug: 'capabilities/frontmatter-to-ontology',
        },
      ],
      edges: [],
      sourceConceptCount: 1,
      sourceKindCounts: { capability: 1 },
      warnings: [],
    } satisfies VaultOntologyDerivation);

    expect(
      insight.nodes.map((n) => [n.id, n.hasOwnDocument, n.evidenceIds[0]]),
    ).toEqual([
      [
        'capability:frontmatter-to-ontology',
        true,
        'capabilities/frontmatter-to-ontology',
      ],
      [
        'element:derive-ontology-from-vault',
        false,
        'capabilities/frontmatter-to-ontology',
      ],
    ]);
  });

  describe('across saves of one folder', () => {
    const note = (slug: string, frontmatter: Record<string, unknown>): WrittenNote => ({ slug, title: slug, frontmatter: { description: 'What it does.', ...frontmatter } });
    const notes = () => [
      note('capabilities/checkout', { kind: 'capability', domain: 'orders', depends_on: ['capabilities/refund'] }),
      note('capabilities/refund', { kind: 'capability', domain: 'orders' }),
      note('domains/orders', { kind: 'domain' }),
      note('projects/shop', { kind: 'project', domains: ['domains/orders'] }),
    ];
    const folder = () => {
      const save = savedFolderOfDocs();
      return async (list: readonly WrittenNote[]) => derivationToInsight((await save(list)).ontology, 'en');
    };

    it('is the same insight when a save changed nothing a screen reads', async () => {
      const insightOf = folder();
      const list = notes();
      const before = await insightOf(list);
      expect(await insightOf(list.map((one, at) => (at === 0 ? { ...one, body: 'A later paragraph.\n\n## Includes\nMore.' } : one)))).toBe(before);
    });

    it('hands back the same node and relation objects for the notes a save did not touch', async () => {
      const insightOf = folder();
      const list = notes();
      const before = await insightOf(list);
      const after = await insightOf(list.map((one, at) => (at === 0 ? { ...one, title: 'Checkout, renamed' } : one)));
      const changed = after.nodes.filter((node, at) => node !== before.nodes[at]);
      expect(changed).toEqual([expect.objectContaining({ title: 'Checkout, renamed', projectIds: ['shop'] })]);
      expect(after.edges).toEqual(before.edges);
      expect(after.edges.every((edge, at) => edge === before.edges[at])).toBe(true);
    });

    it('keeps every unchanged node and relation when one link is removed', async () => {
      const insightOf = folder();
      const list = notes();
      const before = await insightOf(list);
      const after = await insightOf([note('capabilities/checkout', { kind: 'capability', domain: 'orders' }), ...list.slice(1)]);
      expect(after.nodes).toBe(before.nodes);
      expect(after.edges).toHaveLength(before.edges.length - 1);
      expect(after.edges.every((edge) => before.edges.includes(edge))).toBe(true);
    });

    it('carries a changed count, title or project out, and never another folder\'s lists', async () => {
      const insightOf = folder();
      const list = notes();
      const before = await insightOf(list);
      const renamed = list.map((one, at) => (at === 1 ? { ...one, title: 'Refund' } : one));
      expect((await insightOf(renamed)).nodes.map((node) => node.title)).toContain('Refund');
      const grown = await insightOf([...list, note('capabilities/audit', { kind: 'capability' })]);
      expect(grown.sourceConceptCount).toBe(before.sourceConceptCount! + 1);
      const moved = await insightOf([...list.slice(0, 3), note('projects/shop', { kind: 'project' })]);
      expect(moved.nodes.find((node) => node.id === 'domain:orders')?.projectIds).toEqual([]);
      expect((await folder()(notes())).nodes).not.toBe(before.nodes);
    });
  });
});
