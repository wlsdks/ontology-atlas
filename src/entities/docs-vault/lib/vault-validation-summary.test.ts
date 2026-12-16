import { describe, expect, it } from 'vitest';
import { summarizeVaultValidation } from '@/shared/lib/vault-document/validate-vault-document';
import { watchDocumentReads } from '../../../../tests/helpers/watch-document-reads';
import type { VaultDoc, VaultManifest } from '../model/vault-manifest';
import { vaultValidationSummary } from './vault-validation-summary';

const uidOf = (at: number) => `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`;

const docOf = (at: number, frontmatter: Record<string, unknown> = {}, over: Partial<VaultDoc> = {}): VaultDoc => ({
  slug: `capabilities/c${at}`,
  path: `capabilities/c${at}.md`,
  title: `C${at}`,
  description: undefined,
  tags: [],
  frontmatter: { uid: uidOf(at), kind: 'capability', title: `C${at}`, domain: 'domains/one', ...frontmatter },
  updatedAt: '2026-04-01T00:00:00.000Z',
  linksOut: [],
  ...over,
});

const manifestOf = (docs: VaultDoc[]): VaultManifest => ({ generatedAt: '', docs, tree: { name: '', path: '', children: [] } }) as unknown as VaultManifest;
const folderOf = (count: number) => Array.from({ length: count }, (_, at) => docOf(at + 1));
const codes = (manifest: VaultManifest) =>
  vaultValidationSummary(manifest).issuesBySlug.map((row) => [row.slug, row.issues.map((issue) => issue.code)]);

describe('vaultValidationSummary', () => {
  it.each([200, 2000])('judges one document after one edit of a folder of %i files', (count) => {
    const { watched, documentsRead } = watchDocumentReads();
    const docs = folderOf(count).map(watched);
    vaultValidationSummary(manifestOf(docs));
    expect(documentsRead()).toBe(count);

    vaultValidationSummary(manifestOf(docs.with(count >> 1, watched(docOf(count + 1, { kind: 'weird' })))));
    expect(documentsRead()).toBe(1);
  });

  it('gives the same object back while no problem changed, and a new one when one did', () => {
    const docs = [docOf(1, { kind: 'weird' }), docOf(2), docOf(3)];
    const before = vaultValidationSummary(manifestOf(docs));
    expect(vaultValidationSummary(manifestOf(docs.with(1, docOf(2, { title: 'Renamed' }))))).toBe(before);
    const after = vaultValidationSummary(manifestOf(docs.with(0, docOf(1))));
    expect(after).not.toBe(before);
    expect(after.total).toBe(0);
  });

  it('adds an identity two documents claim, and takes it away again once only one does', () => {
    const docs = [docOf(1, { kind: 'weird' }), docOf(2), docOf(3)];
    expect(codes(manifestOf(docs))).toEqual([['capabilities/c1', ['unknown-kind']]]);
    const copied = manifestOf(docs.with(2, docOf(3, { uid: uidOf(1) })));
    expect(codes(copied)).toEqual([
      ['capabilities/c1', ['unknown-kind', 'duplicate-uid']],
      ['capabilities/c3', ['duplicate-uid']],
    ]);
    expect(vaultValidationSummary(copied)).toEqual(summarizeVaultValidation(copied.docs));
    expect(codes(manifestOf(docs))).toEqual([['capabilities/c1', ['unknown-kind']]]);
  });

  it('counts the lines the parser could not read', () => {
    const diagnostics = [{ code: 'malformed-frontmatter-line', message: 'line 3' }] as VaultDoc['diagnostics'];
    expect(codes(manifestOf([docOf(1, {}, { diagnostics })]))).toEqual([['capabilities/c1', ['malformed-frontmatter-line']]]);
  });
});
