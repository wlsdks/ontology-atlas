import { useSyncExternalStore } from 'react';

/** `--container-fold` in rem, for what a container query cannot say: what is drawn outside the page, or read by the page. */
const FOLD_REM = 52.5;

const listeners = new Set<() => void>();
let folds = false;
let stop: (() => void) | null = null;

function read(pane: HTMLElement) {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const next = pane.clientWidth > 0 && pane.clientWidth < FOLD_REM * rem;
  if (next === folds) return;
  folds = next;
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  if (stop === null && typeof ResizeObserver !== 'undefined') {
    const pane = document.querySelector<HTMLElement>('[data-app-shell-pane]');
    if (pane) {
      const observer = new ResizeObserver(() => read(pane));
      observer.observe(pane);
      stop = () => observer.disconnect();
      read(pane);
    }
  }
  return () => {
    listeners.delete(tell);
    if (listeners.size > 0) return;
    stop?.();
    stop = null;
    folds = false;
  };
}

/** Whether the page is narrower than the fold line, as `@max-fold/page` asks it in CSS. Layout asks CSS; this is for the rest. */
export function usePageFolds(): boolean {
  return useSyncExternalStore(subscribe, () => folds, () => false);
}
