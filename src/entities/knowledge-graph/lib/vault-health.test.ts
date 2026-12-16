import { describe, expect, it } from 'vitest';

import { watchDocumentReads } from '../../../../tests/helpers/watch-document-reads';
import { computeVaultHealth, type VaultHealthDoc } from './vault-health';

function mutuallyDependent(size: number): VaultHealthDoc[] {
  const slugs = Array.from({ length: size }, (_, i) => `capabilities/c${String(i).padStart(2, '0')}`);
  return slugs.map((slug) => ({
    slug,
    frontmatter: { kind: 'capability', title: slug, depends_on: slugs.filter((other) => other !== slug) },
  }));
}

describe('computeVaultHealth dependency cycles', () => {
  it('counts every cycle of seven mutually dependent capabilities exactly once', () => {
    const { summary } = computeVaultHealth(mutuallyDependent(7));
    expect(summary.dependencyCycles).toBe(2365);
    expect(summary.dependencyCyclesPartial).toBe(false);
  });

  it('counts one cycle when two references name the same dependency', () => {
    const { summary } = computeVaultHealth([
      { slug: 'capabilities/pay', frontmatter: { kind: 'capability', title: 'Pay', depends_on: ['capabilities/refund', 'refund'] } },
      { slug: 'capabilities/refund', frontmatter: { kind: 'capability', title: 'Refund', dependencies: ['capabilities/pay'] } },
    ]);
    expect(summary.dependencyCycles).toBe(1);
  });

  it('counts a capability that depends on itself as one cycle, however often it names itself', () => {
    const { status, checks, summary } = computeVaultHealth([
      { slug: 'domains/core', frontmatter: { kind: 'domain', title: 'Core', capabilities: ['capabilities/loop'] } },
      {
        slug: 'capabilities/loop',
        frontmatter: { kind: 'capability', title: 'Loop', domain: 'domains/core', depends_on: ['capabilities/loop', 'loop'] },
      },
    ]);
    expect(checks.find((check) => check.id === 'dependency_cycles')).toEqual({ id: 'dependency_cycles', status: 'fail', count: 1 });
    expect(summary.dependencyCycles).toBe(1);
    expect(status).toBe('needs_attention');
  });

  it('marks the count as a floor when eleven mutually dependent capabilities exhaust the step budget', () => {
    const { summary, checks } = computeVaultHealth(mutuallyDependent(11));
    expect(summary.dependencyCyclesPartial).toBe(true);
    expect(checks.find((check) => check.id === 'dependency_cycles')?.status).toBe('fail');
  });
});

describe('computeVaultHealth domain containment', () => {
  it('accepts aliases and generic containment without accepting the wrong relation kind', () => {
    const { missingContainment } = computeVaultHealth([
      { slug: 'domains/핵심', frontmatter: { kind: 'domain', capabilities: ['결제', '결제'], contains: ['저장'], elements: ['capabilities/wrong'] } },
      { slug: 'capabilities/결제', frontmatter: { kind: 'capability', domain: '핵심' } },
      { slug: 'elements/저장', frontmatter: { kind: 'element', domain: 'domains/핵심' } },
      { slug: 'capabilities/wrong', frontmatter: { kind: 'capability', domain: '핵심' } },
      { slug: 'elements/unlinked', frontmatter: { kind: 'element', domain: '핵심' } },
    ]);
    expect(missingContainment).toEqual([
      { slug: 'capabilities/wrong', domain: 'domains/핵심' },
      { slug: 'elements/unlinked', domain: 'domains/핵심' },
    ]);
  });

  it('keeps every member of a large domain linked', () => {
    const slugs = Array.from({ length: 10_000 }, (_, i) => `elements/e${i}`);
    const { missingContainment, summary } = computeVaultHealth([
      { slug: 'domains/core', frontmatter: { kind: 'domain', elements: slugs } },
      ...slugs.map((slug) => ({ slug, frontmatter: { kind: 'element', domain: 'core' } })),
    ]);
    expect(missingContainment).toEqual([]);
    expect(summary.relationRecommendations).toBe(0);
    expect(summary.nodes).toBe(10_001);
  });
});

describe('computeVaultHealth after an edit', () => {
  const concept = (at: number, over: Record<string, unknown> = {}): VaultHealthDoc => ({
    slug: `capabilities/c${at}`,
    frontmatter: { kind: 'capability', title: `C${at}`, depends_on: [`capabilities/c${at + 1}`], ...over },
  });
  const folderOf = (count: number) => Array.from({ length: count }, (_, at) => concept(at));
  const AT = 10;

  it.each([200, 2000])('reads one document after one edit of a folder of %i files', (count) => {
    const { watched, documentsRead } = watchDocumentReads();
    const docs = folderOf(count).map(watched);
    computeVaultHealth(docs);
    expect(documentsRead()).toBe(count);

    const next = docs.with(AT, watched(concept(AT, { depends_on: ['capabilities/c0'] })));
    const health = computeVaultHealth(next);
    expect(documentsRead()).toBe(1);
    expect(health).toEqual(computeVaultHealth(structuredClone(folderOf(count).with(AT, concept(AT, { depends_on: ['capabilities/c0'] })))));
  });

  it('gives the last answer back when an edit changed nothing health reads', () => {
    const docs = folderOf(30);
    const before = computeVaultHealth(docs);
    expect(computeVaultHealth(docs.with(AT, concept(AT, { title: 'Renamed', summary: 'New' })))).toBe(before);
  });

  const recommended = (over: Record<string, unknown> = {}) => concept(AT, { domain: 'capabilities/c3', ...over });
  it.each<[string, VaultHealthDoc]>([
    ['a relation', recommended({ depends_on: ['capabilities/gone'] })],
    ['the kind', recommended({ kind: 'domain' })],
    ['the kind line, now blank', recommended({ kind: '' })],
    ['the slug line', recommended({ slug: 'c11' })],
    ['the domain', recommended({ domain: 'capabilities/c4' })],
    ['the file name', { ...recommended(), slug: 'capabilities/renamed' }],
    ['an unreadable line', { ...recommended(), diagnostics: [{ code: 'malformed-frontmatter-line' }] }],
  ])('computes again when an edit changed %s', (_what, edited) => {
    const docs = folderOf(30).with(AT, recommended());
    const before = computeVaultHealth(docs);
    const after = computeVaultHealth(docs.with(AT, edited));
    expect(after).not.toEqual(before);
    expect(after).toEqual(computeVaultHealth(structuredClone(docs.with(AT, edited))));
  });
});
