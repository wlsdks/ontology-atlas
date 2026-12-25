import { invoke, isTauri } from '@tauri-apps/api/core';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/**
 * A page that comes back reads everything again, which costs more than going on for a few seconds:
 * a person who steps between two windows never makes it rest.
 */
const RESTS_AFTER_MS = 10_000;

/**
 * `src-tauri/src/app_shell/covered_window.rs`: answers when it is no longer as `known`, or after
 * thirty seconds; `null` where Atlas does not look.
 */
const readCovered = (known: boolean | null) => invoke<boolean | null>('window_covered', { known });

/**
 * Makes the page hidden to itself once other windows hid all of it for ten seconds. macOS calls a
 * window visible behind one of exactly its size, so every screen went on reading and drawing there.
 * The answer goes where each screen already looks, `document.visibilityState` and
 * `visibilitychange`; what was drawn last stays, so nothing is blank when the window shows again.
 *
 * It asks only while the window is without focus and the system calls it visible. Focus wakes the
 * page at once, and an answer asked for before that is dropped. Call it before any screen listens.
 */
export function restWhileCovered(): void {
  if (!isTauri()) return;
  const system = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')?.get;
  if (!system) return;
  let isResting = false;
  let soon: CancelDelay | undefined;
  /** Moves whenever asking starts or stops, so a late answer finds itself out of date. */
  let round = 0;

  const systemState = () => system.call(document) as DocumentVisibilityState;
  const state = () => (isResting ? 'hidden' : systemState());
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: state });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => state() === 'hidden' });

  const rest = (rests: boolean) => {
    if (rests === isResting) return;
    isResting = rests;
    // A page the system hides is hidden either way.
    if (systemState() === 'visible') document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  };

  const stop = () => {
    round += 1;
    soon?.();
    rest(false);
  };

  const follow = async (mine: number) => {
    let known: boolean | null = null;
    while (mine === round) {
      const covered: boolean | null = await readCovered(known).catch((failure: unknown) => {
        // Nothing asks again until focus moves, so the page works on as it did before; the app's log says why.
        if (mine === round) stop();
        throw failure;
      });
      if (mine !== round || covered === null) return;
      if (covered === known) continue;
      known = covered;
      soon?.();
      if (covered) soon = pollAgain(() => rest(true), RESTS_AFTER_MS);
      else rest(false);
    }
  };

  const begin = () => {
    stop();
    if (!document.hasFocus() && systemState() === 'visible') void follow(round);
  };
  window.addEventListener('focus', begin);
  window.addEventListener('blur', begin);
  let was = systemState();
  document.addEventListener('visibilitychange', () => {
    if (systemState() === was) return;
    was = systemState();
    begin();
  });
  begin();
}
