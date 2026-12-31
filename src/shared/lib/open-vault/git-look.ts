import { useSyncExternalStore } from 'react';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** Catches a commit made elsewhere while this window keeps the focus, as the folder's own check does. */
const CHECK_MS = 60_000;
/** Coming back to the window tells both its focus and its visibility: one look answers both. */
const RETURN_MS = 100;

/**
 * How often this page had Git read again. Every question about Git carries it
 * (`src-tauri/crates/vault-screens/src/open_vault/evidence.rs`): asks with one number share one read, and a higher one
 * reads again, since a commit, a checkout or an edit outside the folder moves no revision of it.
 */
let look = 0;
const listeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

/**
 * Whether a newer look has followed this one: the render it makes asks, so an effect still holding the older number
 * leaves its question out. A page that looks again as it opens would have each one answered twice.
 */
export function isPastLook(asked: number): boolean {
  return asked !== look;
}

/** Every question on screen is asked again, of Git as it is now. */
export function lookAtGitAgain(): number {
  look += 1;
  for (const listener of listeners) listener();
  return look;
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
