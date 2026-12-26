import { isTauri } from '@tauri-apps/api/core';

/** The cleanup acts on the macOS app only: Windows reads no process's working folder. */
export function isCleanupAvailable(): boolean {
  return isTauri() && !(typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent));
}
