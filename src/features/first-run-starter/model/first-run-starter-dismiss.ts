import { readStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

/** sessionStorage, not localStorage: looking around is a dismiss, not an opt-out, so the guidance returns in a new session. */
export const FIRST_RUN_STARTER_DISMISSED_KEY = 'demo:first-run-starter-dismissed:v1';

export function readFirstRunStarterDismissed(): boolean {
  // Private mode and the like: the module appears again, a safe fallback.
  return readStoredText(FIRST_RUN_STARTER_DISMISSED_KEY, 'session') === '1';
}

export function writeFirstRunStarterDismissed(): void {
  if (typeof window === 'undefined') return;
  writeStoredText(FIRST_RUN_STARTER_DISMISSED_KEY, '1', 'session');
}
