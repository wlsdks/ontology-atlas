import { isTauri } from '@tauri-apps/api/core';

import type { WorkStatusActs } from '@/shared/contract/work-status';

declare module '@/shared/lib/atlas-client/call' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the map joins the others whole
  interface Acts extends WorkStatusActs {}
}

/** The cleanup acts on the macOS app only: Windows reads no process's working folder. */
export function isCleanupAvailable(): boolean {
  return isTauri() && !(typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent));
}
