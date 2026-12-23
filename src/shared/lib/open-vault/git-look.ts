import { useSyncExternalStore } from 'react';
import { afterRest, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** Catches what no notice told of: an edit of cited code, or a commit where history is not watched. */
const CHECK_MS = 60_000;
/** Coming back to the window tells both its focus and its visibility: one look answers both. */
const RETURN_MS = 100;
/** A rebase or a pull moves history many times over: one look follows the last of them. */
const HISTORY_REST_MS = 700;

/**
 * How often this page had Git read again. Every question about Git carries it
 * (`src-tauri/src/open_vault/evidence.rs`): asks with one number share one read, and a higher one
 * reads again, since a commit, a checkout or an edit outside the folder moves no revision of it.
 */
let look = 0;
const listeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

/** Every question on screen is asked again, of Git as it is now. */
export function lookAtGitAgain(): number {
  look += 1;
  for (const listener of listeners) listener();
  return look;
}

let resting: CancelDelay | null = null;

/** Git's record of a commit or a checkout changed on disk. A hidden window looks when it returns. */
export function historyMoved(): void {
  resting?.();
  resting = afterRest(() => {
    resting = null;
    if (document.visibilityState === 'visible') lookAtGitAgain();
  }, HISTORY_REST_MS);
}

function watch(): () => void {
  let returning: CancelDelay | undefined;
  const check = () => {
    returning = undefined;
    if (document.visibilityState === 'visible') lookAtGitAgain();
  };
  const returned = () => {
    returning ??= pollAgain(check, RETURN_MS);
  };
  window.addEventListener('focus', returned);
  document.addEventListener('visibilitychange', returned);
  const timer = window.setInterval(check, CHECK_MS);
  return () => {
    window.removeEventListener('focus', returned);
    document.removeEventListener('visibilitychange', returned);
    window.clearInterval(timer);
    returning?.();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  stopWatching ??= watch();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stopWatching?.();
    stopWatching = null;
  };
}

const currentLook = () => look;

/** The number to ask Git with; while a screen reads it, the window's return and a timer raise it. */
export function useGitLook(): number {
  return useSyncExternalStore(subscribe, currentLook, () => 0);
}
