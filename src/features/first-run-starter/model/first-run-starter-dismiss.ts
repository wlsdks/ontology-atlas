import { readStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

/** sessionStorage, not localStorage: looking around is a dismiss, not an opt-out, so the guidance returns in a new session. */
export const FIRST_RUN_STARTER_DISMISSED_KEY = 'demo:first-run-starter-dismissed:v1';

export function readFirstRunStarterDismissed(
  key: string = FIRST_RUN_STARTER_DISMISSED_KEY,
): boolean {
  // Private mode and the like: the module appears again, a safe fallback.
  return readStoredText(key, 'session') === '1';
}

export function writeFirstRunStarterDismissed(
  key: string = FIRST_RUN_STARTER_DISMISSED_KEY,
): void {
  if (typeof window === 'undefined') return;
  writeStoredText(key, '1', 'session');
}
