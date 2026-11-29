import { useMemo } from 'react';
import { useLocalVaultState } from '@/entities/vault-session';
import type { VaultManifest } from '@/entities/docs-vault';
import {
  summarizeVaultValidation,
  type VaultValidationSummary,
} from '@/shared/lib/vault-document/validate-vault-document';

const summaryCache = new WeakMap<VaultManifest, VaultValidationSummary>();
function manifestValidation(manifest: VaultManifest): VaultValidationSummary {
  const cached = summaryCache.get(manifest);
  if (cached) return cached;
  const result = summarizeVaultValidation(
    manifest.docs.map((doc) => ({
      slug: doc.slug,
      frontmatter: doc.frontmatter ?? {},
      // Parser diagnostics ride along, so an unreadable frontmatter line counts as broken.
      diagnostics: doc.diagnostics,
    })),
  );
  summaryCache.set(manifest, result);
  return result;
}

const EMPTY_SUMMARY: VaultValidationSummary = {
  ok: true,
  total: 0,
  errorCount: 0,
  warningCount: 0,
  issuesBySlug: [],
};

export function useVaultValidationSummary(): VaultValidationSummary {
  const vault = useLocalVaultState('manifest', 'status');

  return useMemo(() => {
    if (vault.status === 'loaded' && vault.manifest) {
      return manifestValidation(vault.manifest);
    }
    return EMPTY_SUMMARY;
  }, [vault.status, vault.manifest]);
}
