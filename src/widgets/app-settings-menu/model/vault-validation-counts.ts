import { vaultValidationSummary, type VaultManifest } from '@/entities/docs-vault';

type ValidationCounts = { errorCount: number; warningCount: number } | null;

/** The same problems the map's row lists, counted; null when there is none. */
export function vaultValidationCounts(manifest: VaultManifest): ValidationCounts {
  const { errorCount, warningCount } = vaultValidationSummary(manifest);
  return errorCount === 0 && warningCount === 0 ? null : { errorCount, warningCount };
}
