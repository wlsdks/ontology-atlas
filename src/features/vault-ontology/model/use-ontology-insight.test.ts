import { describe, expect, it } from 'vitest';
import { derivationToInsight } from './use-ontology-insight';
import { deriveOntologyFromVault, type VaultDoc, type VaultManifest, type VaultOntologyDerivation } from '@/entities/docs-vault';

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

  it('hands back the same node objects for the documents a save did not touch', () => {
    const doc = (slug: string, frontmatter: Record<string, unknown>): VaultDoc => ({
      slug, path: `${slug}.md`, title: slug, tags: [], frontmatter, updatedAt: '', linksOut: [],
    });
    const manifest: VaultManifest = {
      version: '1',
      generatedAt: '',
      docs: [
        doc('projects/shop', { kind: 'project', domains: ['domains/orders'] }),
        doc('domains/orders', { kind: 'domain' }),
        doc('capabilities/checkout', { kind: 'capability', domain: 'orders' }),
      ],
      backlinkSources: {},
      tags: {},
      tree: { name: 'vault', path: '', type: 'dir' },
    };
    const before = derivationToInsight(deriveOntologyFromVault(manifest), 'en');
    const docs = manifest.docs.slice();
    docs[2] = { ...docs[2]!, title: 'Checkout, renamed' };
    const after = derivationToInsight(deriveOntologyFromVault({ ...manifest, docs }), 'en');

    expect(after.nodes[0]).toBe(before.nodes[0]);
    expect(after.nodes[1]).toBe(before.nodes[1]);
    expect(after.nodes[2]).not.toBe(before.nodes[2]);
    expect(after.nodes[2]).toMatchObject({ title: 'Checkout, renamed', projectIds: ['shop'] });
    expect(after.edges).toEqual(before.edges);
    expect(after.edges[0]).toBe(before.edges[0]);
  });

  describe('across saves of one folder', () => {
    const doc = (slug: string, frontmatter: Record<string, unknown>): VaultDoc => ({
      slug, path: `${slug}.md`, title: slug, tags: [], frontmatter, updatedAt: '', linksOut: [],
    });
    const docs = () => [
      doc('projects/shop', { kind: 'project', domains: ['domains/orders'] }),
      doc('domains/orders', { kind: 'domain' }),
      doc('capabilities/checkout', { kind: 'capability', domain: 'orders', depends_on: ['capabilities/refund'] }),
      doc('capabilities/refund', { kind: 'capability', domain: 'orders' }),
    ];
    const insightOf = (list: VaultDoc[]) => derivationToInsight(deriveOntologyFromVault({
      version: '1', generatedAt: '', docs: list, backlinkSources: {}, tags: {}, tree: { name: 'vault', path: '', type: 'dir' },
    }), 'en');

    it('is the same insight when a save changed nothing a screen reads', () => {
      const list = docs();
      const before = insightOf(list);
      const saved = list.slice();
      saved[2] = { ...saved[2]!, updatedAt: '2026-12-16T00:00:00.000Z' };
      expect(insightOf(saved)).toBe(before);
    });

    it('keeps every unchanged node and relation when one link is removed', () => {
      const list = docs();
      const before = insightOf(list);
      const saved = list.slice();
      saved[2] = doc('capabilities/checkout', { kind: 'capability', domain: 'orders' });
      const after = insightOf(saved);
      expect(after.nodes).toBe(before.nodes);
      expect(after.edges).toHaveLength(before.edges.length - 1);
      expect(after.edges.every((edge) => before.edges.includes(edge))).toBe(true);
    });

    it('carries a changed count, title or project out, and never another folder\'s lists', () => {
      const list = docs();
      const before = insightOf(list);
      const renamed = list.slice();
      renamed[3] = { ...renamed[3]!, title: 'Refund' };
      expect(insightOf(renamed).nodes.map((node) => node.title)).toContain('Refund');
      const grown = insightOf([...list, doc('capabilities/audit', { kind: 'capability' })]);
      expect(grown.sourceConceptCount).toBe(before.sourceConceptCount! + 1);
      const moved = list.slice();
      moved[0] = doc('projects/shop', { kind: 'project' });
      expect(insightOf(moved).nodes.find((node) => node.id === 'domain:orders')?.projectIds).toEqual([]);
      expect(insightOf(docs()).nodes).not.toBe(before.nodes);
    });
  });
});
