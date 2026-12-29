import { isTauri } from '@tauri-apps/api/core';

import { call } from '../atlas-client/call';

/** The cleanup acts on the macOS app only: Windows reads no process's working folder. */
export function isCleanupAvailable(): boolean {
  return isTauri() && !(typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent));
}

/** What a cleanup would remove and why the rest stays, judged from origin as last fetched: it asks no network. */
export async function readCleanupPlan(repositoryPath: string) {
  return isCleanupAvailable() ? call('work_status_cleanup_plan', { repositoryPath }) : ({ kind: 'ok', value: null } as const);
}
