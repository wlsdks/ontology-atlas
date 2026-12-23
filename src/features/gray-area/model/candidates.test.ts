import { describe, expect, it } from 'vitest';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { buildGrayAreaCandidates, dependentsOf, findingKey, joinedTo } from './candidates';
import { buildGrayAreaInvestigation } from './investigation';

function snapshot(): GrayAreaSnapshot {
  return {
    contract: 'grayAreaEvidence:v1', snapshotId: 'sha256:one', measuredAt: '2026-09-28',
    basis: { projectSlug: 'project', selectedUids: ['a'], sourceId: 'repo', sourceFingerprint: 'source', graphDigest: 'graph', bodyDigest: 'body', bindingDigest: 'binding' },
    nodes: [
      { uid: 'a', slug: 'capabilities/a', title: 'A', kind: 'capability', path: 'src/a.ts', body: 'A', bodyDigest: 'a' },
      { uid: 'b', slug: 'elements/b', title: 'B', kind: 'element', path: 'src/b.ts', body: '## Uncertainty\n- src/b.ts was not read.', bodyDigest: 'b' },
      { uid: 'c', slug: 'elements/c', title: 'C', kind: 'element', path: 'src/c.ts', body: 'C', bodyDigest: 'c' },
    ],
    edges: [{ from: 'capabilities/a', to: 'elements/b', via: 'dependencies' }],
    imports: [{ from: 'src/a.ts', to: 'src/c.ts', kind: 'static', sourceRole: 'production', importUsage: 'value' }],
    drift: [{ slug: 'elements/b', path: 'src/b.ts', documentChangedAt: '2026-09-01', sourceChangedAt: '2026-09-20' }],
    recordedReads: [{ slug: 'elements/b', kind: 'unread-file', statement: 'src/b.ts was not read.', paths: ['src/b.ts'], ranges: [] }], witnesses: [],
    coverage: { filesScanned: 3, maxFiles: 2000, importsAvailable: true, importsLimited: false, unresolvedImports: 0, unsupported: [], readsLimited: false, recordedReadsTotal: 1, dates: 'compared', undated: 0, limits: [] },
  };
}
describe('bounded gray-area candidates', () => {
  it('bounds relation reads when many source changes share a dependency', () => {
    const s = snapshot();
    let relationReads = 0;
    const unrelated = Array.from({ length: 1000 }, (_, i) => ({
      from: `other-${i}`, to: `unused-${i}`,
      get via() { relationReads += 1; return 'dependencies'; },
    }));
    s.edges = [...unrelated, ...s.edges];
    s.drift = Array.from({ length: 1000 }, () => ({ ...s.drift[0] }));
    expect(buildGrayAreaCandidates(s).find(r => r.kind === 'changed-source')).toMatchObject({
      slug: 'elements/b', relatedSlug: null, path: ['capabilities/a', 'elements/b'],
    });
    expect(relationReads).toBeLessThan(s.edges.length * 8);
  });

  it('joins exact code paths to known identities without making a missing import a graph edge', () => {
    const s = snapshot(); const rows = buildGrayAreaCandidates(s);
    const c = rows.find(r => r.kind === 'missing-link');
    expect(c).toMatchObject({ slug: 'capabilities/a', relatedSlug: 'elements/c', currency: 'observed', sourcePaths: ['src/a.ts', 'src/c.ts'] });
    expect(c?.path).toEqual(['capabilities/a']);
    expect(s.edges).toHaveLength(1);
  });
  it('lists changed code of every document in the scope, though nothing depends on it', () => {
    const s = snapshot(); expect(buildGrayAreaCandidates(s).find(r => r.kind === 'changed-source')?.path).toEqual(['capabilities/a', 'elements/b']);
    s.edges = []; s.drift[0].slug = 'capabilities/a';
    expect(buildGrayAreaCandidates(s).find(r => r.kind === 'changed-source')?.path).toEqual(['capabilities/a']);
  });
  it('keeps authored uncertainty explicitly unverified instead of asserting an active defect', () => {
    expect(buildGrayAreaCandidates(snapshot()).find(r => r.kind === 'recorded-gap')).toMatchObject({ currency: 'recorded-unverified', statement: 'src/b.ts was not read.' });
  });
  it('does not revive a statement removed from the current body', () => {
    const s = snapshot(); s.nodes[1].body = '## Uncertainty\n- Resolved: src/b.ts was read in full.';
    expect(buildGrayAreaCandidates(s).some(r => r.kind === 'recorded-gap')).toBe(false);
  });
  it('keeps a current gap when a later unrelated note is resolved', () => {
    const s = snapshot(); s.nodes[1].body += '\n- The deployment gap resolved after reading src/deploy.ts.';
    expect(buildGrayAreaCandidates(s).some(r => r.kind === 'recorded-gap')).toBe(true);
  });
  it('never promotes type-only, test, unknown or dynamic edges into the initial missing-link signal', () => {
    for (const change of [{ importUsage: 'type_only' }, { sourceRole: 'test' }, { sourceRole: 'unknown' }, { kind: 'dynamic' }]) {
      const s = snapshot(); Object.assign(s.imports[0], change);
      expect(buildGrayAreaCandidates(s).some(r => r.kind === 'missing-link')).toBe(false);
    }
  });
  it('refuses an ambiguous source endpoint and already recorded dependency', () => {
    const s = snapshot(); s.nodes.push({ ...s.nodes[2], uid: 'd', slug: 'elements/d' });
    expect(buildGrayAreaCandidates(s).some(r => r.kind === 'missing-link')).toBe(false);
    const t = snapshot(); t.edges.push({ from: 'capabilities/a', to: 'elements/c', via: 'dependencies' });
    expect(buildGrayAreaCandidates(t).some(r => r.kind === 'missing-link')).toBe(false);
  });
  it('binds dismissible candidate identity to full snapshot evidence, including body changes', () => {
    const s = snapshot(); const first = buildGrayAreaCandidates(s)[0]?.id;
    s.snapshotId = 'sha256:body-changed'; expect(buildGrayAreaCandidates(s)[0]?.id).not.toBe(first);
  });
  it('keeps unrelated components out', () => {
    const s = snapshot(); s.basis.selectedUids = ['c'];
    expect(buildGrayAreaCandidates(s).some(r => r.kind === 'recorded-gap' || r.kind === 'changed-source')).toBe(false);
  });
  it('uses selected group containment as scope, without inventing an impact edge', () => {
    const s=snapshot();s.nodes.push({uid:'domain',slug:'domains/x',kind:'domain',title:'X',body:'X',bodyDigest:'x'});
    s.edges.push({from:'capabilities/a',to:'domains/x',via:'domain'});s.basis.selectedUids=['domain'];
    const candidate=buildGrayAreaCandidates(s).find(r=>r.kind==='missing-link');expect(candidate?.slug).toBe('capabilities/a');expect(candidate?.path).toEqual(['capabilities/a']);
  });

  it('lists every finding: the chosen concepts first, their newest code change before the older ones', () => {
    const s = snapshot();
    const extra = ['d', 'e', 'f', 'g'];
    for (const name of extra) {
      s.nodes.push({ uid: name, slug: `capabilities/${name}`, title: name, kind: 'capability', path: `src/${name}.ts`, body: name, bodyDigest: name });
      s.drift.push({ slug: `capabilities/${name}`, path: `src/${name}.ts`, documentChangedAt: '2026-09-01', sourceChangedAt: `2026-09-1${extra.indexOf(name)}` });
    }
    s.basis.selectedUids = ['a', ...extra];
    const rows = buildGrayAreaCandidates(s);
    expect(rows.map(r => `${r.kind} ${r.slug}`)).toEqual([
      'changed-source capabilities/g', 'changed-source capabilities/f', 'changed-source capabilities/e', 'changed-source capabilities/d',
      'missing-link capabilities/a', 'changed-source elements/b', 'recorded-gap elements/b',
    ]);
    expect(rows.map(joinedTo)).toEqual([null, null, null, null, null, 'capabilities/a', 'capabilities/a']);
  });
  it('names one finding the same way in the next check, whose ids differ', () => {
    const s = snapshot(); const first = buildGrayAreaCandidates(s).map(findingKey);
    s.snapshotId = 'sha256:next'; s.drift[0].sourceChangedAt = '2026-09-21';
    expect(buildGrayAreaCandidates(s).map(findingKey)).toEqual(first);
  });
  it('takes the elements of a chosen capability for its own, not for something it is joined to', () => {
    const s = snapshot(); s.edges = [{ from: 'capabilities/a', to: 'elements/b', via: 'elements' }];
    const changed = buildGrayAreaCandidates(s).find(r => r.kind === 'changed-source')!;
    expect(changed).toMatchObject({ slug: 'elements/b', path: ['elements/b'] });
    expect(joinedTo(changed)).toBeNull();
  });
  it('gives the sentence of the capability an element belongs to before what depends on it', () => {
    const s = snapshot(); s.nodes[0]!.definition = 'A gives the coupon back.';
    s.edges.push({ from: 'capabilities/a', to: 'elements/b', via: 'elements' }, { from: 'elements/c', to: 'elements/b', via: 'dependencies', rationale: 'C reads B.' }, { from: 'domains/d', to: 'elements/b', via: 'elements' });
    expect(dependentsOf(s, 'elements/b')).toEqual([{ slug: 'capabilities/a', reason: 'A gives the coupon back.' }, { slug: 'elements/c', reason: 'C reads B.' }]);
  });
  it('sends that capability with a question about the changed element, and with no other', () => {
    const s = snapshot(); s.basis.selectedUids = ['b']; s.nodes[0]!.body = 'A gives the coupon back.';
    s.edges = [{ from: 'capabilities/a', to: 'elements/b', via: 'elements' }];
    const sent = (kind: string) => buildGrayAreaInvestigation(s, buildGrayAreaCandidates(s).find(r => r.kind === kind)!);
    expect(sent('changed-source')).toContain('A gives the coupon back.');
    expect(sent('recorded-gap')).not.toContain('A gives the coupon back.');
  });
  it('gives each concept that depends on one once, those that say why first', () => {
    const s = snapshot();
    s.edges.push({ from: 'elements/c', to: 'elements/b', via: 'dependencies', rationale: 'C reads B.' }, { from: 'elements/c', to: 'elements/b', via: 'depends_on' });
    expect(dependentsOf(s, 'elements/b')).toEqual([{ slug: 'elements/c', reason: 'C reads B.' }, { slug: 'capabilities/a', reason: null }]);
  });
});
