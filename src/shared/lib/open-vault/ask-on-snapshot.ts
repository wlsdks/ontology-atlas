import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import type { OpenVaultIdentity } from './open-vault-protocol';

/** A snapshot this page holds as Rust's current one. */
export interface HeldSnapshot {
  /** The name Rust last gave it; a renewal replaces it. */
  identity: OpenVaultIdentity;
  /**
   * Sends the snapshot once more and resolves with whether Rust took it. Once the page holds another
   * snapshot it sends nothing and resolves `false`: that one's own requests answer instead.
   */
  renew(): Promise<boolean>;
}

/**
 * Asks Rust on a held snapshot. Refused as `stale-revision` while the page still holds it, the
 * snapshot is sent once more and the request repeated once; a second refusal is the caller's.
 */
export async function askOnSnapshot<Reply>(
  held: HeldSnapshot,
  ask: (identity: OpenVaultIdentity) => Promise<Reply>,
): Promise<Reply> {
  const asked = held.identity;
  try {
    return await ask(asked);
  } catch (error) {
    if (failureCodeOf(error) !== 'stale-revision') throw error;
    // Another request may have renewed it while this one was out.
    if (held.identity === asked && !(await held.renew())) throw error;
    return ask(held.identity);
  }
}
