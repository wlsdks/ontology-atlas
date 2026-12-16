import { expect, it } from 'vitest';
import { vaultValidationSummary, type VaultManifest } from '@/entities/docs-vault';
import { vaultValidationCounts } from './vault-validation-counts';

const manifestOf = (docs: object[]) => ({ docs }) as unknown as VaultManifest;
const concept = {
  slug: 'domains/one',
  frontmatter: { uid: '00000000-0000-4000-8000-000000000001', kind: 'domain', title: 'One' },
};

it('counts an unreadable frontmatter line, as the row on the map does', () => {
  const manifest = manifestOf([{ ...concept, diagnostics: [{ code: 'malformed-frontmatter-line', message: 'line 3' }] }]);
  const { errorCount, warningCount } = vaultValidationSummary(manifest);
  expect(errorCount).toBe(1);
  expect(vaultValidationCounts(manifest)).toEqual({ errorCount, warningCount });
});

it('says nothing about a folder without problems', () => {
  expect(vaultValidationCounts(manifestOf([concept]))).toBeNull();
});
