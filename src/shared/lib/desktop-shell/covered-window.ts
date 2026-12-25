import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** `src-tauri/src/app_shell/covered_window.rs` tells it on macOS. */
const COVERED_EVENT = 'window-covered';

/**
 * Makes the page hidden to itself while other windows hide all of it. macOS calls a window visible
 * behind one of exactly its size, so every screen went on reading and drawing there. The answer
 * goes where each screen already looks, `document.visibilityState` and `visibilitychange`; what was
 * drawn last stays, so nothing is blank when the window shows again.
 */
export function restWhileCovered(): void {
  if (!isTauri()) return;
  let covered = false;
  const system = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')?.get;
  if (!system) return;
  const systemState = () => system.call(document) as DocumentVisibilityState;
  const state = () => (covered ? 'hidden' : systemState());
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: state });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => state() === 'hidden' });

  // Refused, it goes to the app's log, and the page works on behind another window as it did before.
  void listen<boolean>(COVERED_EVENT, ({ payload }) => {
    if (payload === covered) return;
    covered = payload;
    // A page macOS hides itself is hidden either way.
    if (systemState() === 'visible') document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
}
