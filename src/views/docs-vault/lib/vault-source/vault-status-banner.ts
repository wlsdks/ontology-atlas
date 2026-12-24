import type { LocalVaultState } from '@/entities/vault-session';

/**
 * The sentence for a folder Docs could not open, as a `docsVault` message key. Each code owns a
 * finished sentence; the cause is appended only when there is one, so no empty brackets are drawn.
 */
export function vaultStatusBanner({ status, errorCode, errorMessage }: Pick<LocalVaultState, 'status' | 'errorCode' | 'errorMessage'>): { key: string; values?: { message: string } } {
  if (status === 'permission-needed') return { key: 'vaultStatus.permissionNeededBanner' };
  // A rejection is not a failure; do not leak the cause string.
  if (errorCode === 'root-rejected') return { key: 'vaultStatus.rootRejectedBanner' };
  if (errorCode === 'grant-needed') return { key: 'vaultStatus.grantNeededBanner' };
  if (errorCode === 'newer-grants') return { key: 'vaultStatus.newerGrantsBanner' };
  if (errorCode === 'path-missing') return { key: 'vaultStatus.pathMissingBanner' };
  if (errorCode === 'permission-denied') return { key: 'vaultStatus.permissionDeniedBanner' };
  return errorMessage ? { key: 'vaultStatus.errorBanner', values: { message: errorMessage } } : { key: 'vaultStatus.unknownErrorBanner' };
}
