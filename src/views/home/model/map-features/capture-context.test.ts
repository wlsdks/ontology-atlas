import { describe, expect, it } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import type { AnalysisCaptureContext } from '@/features/acp-session';
import { questionCaptureContext } from './capture-context';

const projectUid = '11111111-1111-4111-8111-111111111111';
const doc: VaultDoc = { slug: 'project', path: 'project.md', title: 'Project', frontmatter: { kind: 'project', uid: projectUid }, tags: [], updatedAt: '2026-10-04', linksOut: [] };
const base: AnalysisCaptureContext = {
  mode: 'meaning', surface: 'map', handle: null, writable: false, fileHandles: new Map(),
  scope: { projectSlug: 'project', projectUid, targetSlugs: [], profileSlug: null }, graph: { nodes: [], edges: [] }, sourceFingerprint: null, profileHash: null,
};
const record = { projectSlug: 'project', projectUid, targetSlugs: ['elements/a'], restsOn: 'sha256:a' };
const basis = { nonce: 1, vaultPath: '/vault', text: 'text', sourceRoot: '/code', label: 'A', title: 'Check', refused: null, record };

describe('capture context for a question asked from a panel', () => {
  it('binds exact targets and source to the question without changing generic capture', () => {
    const context = questionCaptureContext(base, basis, '/vault', [doc]);
    expect(context?.scope).toMatchObject({ targetSlugs: ['elements/a'], projectUid });
    expect(context?.sourceFingerprint).toBe('sha256:a');
    expect(base.scope.targetSlugs).toEqual([]);
    expect(base.sourceFingerprint).toBeNull();
  });
  it('refuses another vault, another project identity and a question that keeps no record', () => {
    expect(questionCaptureContext(base, basis, '/other', [doc])).toBeNull();
    expect(questionCaptureContext(base, basis, '/vault', [{ ...doc, frontmatter: { kind: 'project', uid: 'another' } }])).toBeNull();
    expect(questionCaptureContext(base, { ...basis, record: null }, '/vault', [doc])).toBeNull();
    expect(questionCaptureContext(base, null, '/vault', [doc])).toBeNull();
  });
});
