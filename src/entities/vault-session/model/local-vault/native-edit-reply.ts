import type { EditReply } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { editErrorCodeOf } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { changedOnDiskErrorOf } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import type { ReferrerListKept, ReferrerListMove } from '@/entities/docs-vault';

import type { ReferrerRewriteReport } from './referrer-rewrite';
import { VaultConflictError } from './vault-identity-guards';

/** The report a rename or a kind change gives its screen, from the command's reply. */
export function referrerReportOf(reply: EditReply): ReferrerRewriteReport {
  return {
    referrers: reply.referrers.map((referrer) => ({
      slug: referrer.slug,
      moved: referrer.moved.map((entry) => ({
        ref: entry.reference,
        from: entry.from as ReferrerListMove['from'],
        to: entry.to as ReferrerListMove['to'],
      })),
      kept: referrer.kept.map((entry) => ({ ref: entry.reference, key: entry.key as ReferrerListKept['key'] })),
      failed: referrer.failed,
    })),
  };
}

const IDENTITY_ERROR_NAMES = {
  'identity-uid': 'VaultIdentityUidError',
  'identity-history': 'VaultIdentityHistoryError',
} as const;

/**
 * A refused save as the error the in-page writer threw for it: a conflict as `VaultConflictError`,
 * an identity refusal named as before, a known code without its prefix. Any other failure as is.
 */
export function editFailureOf(error: unknown, slug: string): unknown {
  const changed = changedOnDiskErrorOf(error, `${slug}.md`);
  if (changed) return new VaultConflictError(slug, changed.expectedMtime, changed.currentMtime);
  const code = editErrorCodeOf(error);
  if (!code) return error;
  const text = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
  const refusal = new Error(text.slice(code.length + 2));
  if (code === 'identity-uid' || code === 'identity-history') refusal.name = IDENTITY_ERROR_NAMES[code];
  return refusal;
}
