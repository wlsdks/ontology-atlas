import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';

/** The detail Rust gives an ungranted folder's refusal when a newer Atlas wrote the grants (`grants.rs`). */
export const NEWER_GRANTS = 'granted-by-newer-atlas';

/** Whether `error` refuses a folder the person chose before, in a newer Atlas's list this one cannot read. */
export function refusedByNewerGrants(error: unknown): boolean {
  return parseNativeError(error).detail === NEWER_GRANTS;
}
