import type { RequestKind } from './open-vault-protocol';

const lastNumberByKind = new Map<RequestKind, number>();

/**
 * The next number of a request of `kind` from this page, starting at 1. Rust refuses a number at
 * or below one it has seen for the same kind, so every caller of a kind draws from this one
 * counter: two mounted palettes never reuse each other's numbers.
 */
export function nextRequestNumber(kind: RequestKind): number {
  const next = (lastNumberByKind.get(kind) ?? 0) + 1;
  lastNumberByKind.set(kind, next);
  return next;
}
