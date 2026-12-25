import { invoke, isTauri } from '@tauri-apps/api/core';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

const LOOK_EVERY_MS = 1000;
/** While the page rests, so one that shows again moves again before a person has looked at it. */
const LOOK_EVERY_RESTING_MS = 250;
/**
 * A page that comes back reads everything again, which costs more than going on for a few seconds:
 * a person who steps between two windows never makes it rest.
 */
const RESTS_AFTER_MS = 10_000;

/** `src-tauri/src/app_shell/covered_window.rs`; `null` where Atlas does not look. */
const readCovered = () => invoke<boolean | null>('window_covered');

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
  let coveredSinceMs: number | null = null;
  let next: CancelDelay | undefined;
  /** Moves whenever looking starts or stops, so a late answer finds itself out of date. */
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

  const look = async (mine: number) => {
    const covered = await readCovered().catch((failure: unknown) => {
      // Nothing asks again until focus moves, so the page works on as it did before; the app's log says why.
      if (mine === round) rest(false);
      throw failure;
    });
    if (mine !== round || covered === null) return;
    if (covered) coveredSinceMs ??= performance.now();
    else coveredSinceMs = null;
    rest(coveredSinceMs !== null && performance.now() - coveredSinceMs >= RESTS_AFTER_MS);
    if (mine === round) next = pollAgain(() => void look(mine), isResting ? LOOK_EVERY_RESTING_MS : LOOK_EVERY_MS);
  };

  const begin = () => {
    round += 1;
    next?.();
    coveredSinceMs = null;
    rest(false);
    if (!document.hasFocus() && systemState() === 'visible') void look(round);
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
