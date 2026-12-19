import { readStoredText, removeStoredText, writeStoredText } from "@/shared/lib/preferences/preference-storage/browser-storage";
/**
 * The "seen up to here" timestamp, one slot per vault. The key derivation is a pure function so
 * tests lock it by behaviour; a source scan for the scoping name cannot prove the wiring exists.
 */
const READ_AT_KEY_PREFIX = 'atlas.agentActivity.readAt:';

/** The global key from before vaults were scoped is never read back (the vault it was stamped in is unknowable); it is only cleared once. */
export const LEGACY_UNSCOPED_READ_AT_KEY = 'atlas.agentActivity.readAt';

export function readAtStorageKey(vaultScope: string): string {
  return `${READ_AT_KEY_PREFIX}${vaultScope}`;
}

export function readReadAt(vaultScope: string): number {
  const parsed = Number.parseInt(readStoredText(readAtStorageKey(vaultScope)) ?? '', 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function writeReadAt(vaultScope: string, at: number): void {
  if (typeof window === 'undefined') return;
  writeStoredText(readAtStorageKey(vaultScope), String(at));
}

export function forgetLegacyUnscopedReadAt(): void {
  if (typeof window === 'undefined') return;
  removeStoredText(LEGACY_UNSCOPED_READ_AT_KEY);
}
