import { useMemo } from 'react';
import { useLocalVaultState } from '@/entities/vault-session';
import { vaultValidationSummary } from '@/entities/docs-vault';
import type { VaultValidationSummary } from '@/shared/lib/vault-document/validate-vault-document';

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
      return vaultValidationSummary(vault.manifest);
    }
    return EMPTY_SUMMARY;
  }, [vault.status, vault.manifest]);
}
