import type { EditReply } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { editErrorCodeOf } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { changedOnDiskErrorOf } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';
import { toErrorMessage } from '@/shared/lib/failures/error-message';
import type { CONTAINMENT_LISTS } from '@/shared/lib/open-vault/validation-protocol';
import { VaultConflictError } from './vault-identity-guards';

type ContainmentKey = (typeof CONTAINMENT_LISTS)[number]['list'];

/** An entry a kind change moved from one of a referrer's lists to another. */
export interface ReferrerListMove {
  ref: string;
  from: ContainmentKey;
  to: ContainmentKey;
}

/** An entry a kind change left where it was: the new kind has no list there. */
export interface ReferrerListKept {
  ref: string;
  key: ContainmentKey | 'domain';
}

/** What a move or a kind change did to one note that names the moved one. */
interface ReferrerRewriteOutcome {
  slug: string;
  moved: ReferrerListMove[];
  kept: ReferrerListKept[];
  /** Its rewrite was refused or failed to write; the file on disk is unchanged. */
  failed: boolean;
}

export interface ReferrerRewriteReport {
  referrers: ReferrerRewriteOutcome[];
}

export const EMPTY_REFERRER_REPORT: ReferrerRewriteReport = { referrers: [] };

/** The report a rename or a kind change gives its screen, from the command's reply. */
export function referrerReportOf(reply: EditReply): ReferrerRewriteReport {
  return {
    referrers: reply.referrers.map((referrer) => ({
      slug: referrer.slug,
      moved: referrer.moved.map((entry) => ({
        ref: entry.reference,
        from: entry.from as ContainmentKey,
        to: entry.to as ContainmentKey,
      })),
      kept: referrer.kept.map((entry) => ({ ref: entry.reference, key: entry.key as ContainmentKey | 'domain' })),
      failed: referrer.failed,
    })),
  };
}

const IDENTITY_ERROR_NAMES = {
  'identity-uid': 'VaultIdentityUidError',
  'identity-history': 'VaultIdentityHistoryError',
  'identity-kind': 'VaultIdentityKindError',
} as const;

/**
 * A refused save as the error the in-page writer threw for it: a conflict as `VaultConflictError`,
 * an identity refusal named as before, a known code as a coded failure. Any other failure as is.
 */
export function editFailureOf(error: unknown, slug: string): unknown {
  const changed = changedOnDiskErrorOf(error, `${slug}.md`);
  if (changed) return new VaultConflictError(slug, changed.expectedMtime, changed.currentMtime);
  const code = editErrorCodeOf(error);
  if (!code) return error;
  const refusal = codedFailure(code, (toErrorMessage(error) ?? '').slice(code.length + 2));
  if (code === 'identity-uid' || code === 'identity-history' || code === 'identity-kind') refusal.name = IDENTITY_ERROR_NAMES[code];
  return refusal;
}

/** Runs a save of `slug`'s file; a refusal by the operating system says which file was not saved. */
export async function namingRefusedFile<T>(slug: string, save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    throw failureCodeOf(error) === 'permission-denied' ? codedFailure('write-refused', `${slug}.md`) : error;
  }
}
