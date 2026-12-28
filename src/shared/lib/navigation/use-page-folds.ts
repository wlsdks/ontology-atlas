import { useSyncExternalStore } from 'react';

/** The widths a page folds its list at, as `app/styles/tokens.css` names them: `--container-fold`, `--container-wide`. */
export type FoldLine = 'fold' | 'wide';
/** The first in rem, the second in px, for what a container query cannot say: what is drawn outside the page, or read by the page. */
const FOLD_REM = 52.5;
const WIDE_PX = 1208;

const listeners = new Set<() => void>();
/** The first line the page is narrower than. */
let under: FoldLine | null = null;
let stop: (() => void) | null = null;

function read(pane: HTMLElement) {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const width = pane.clientWidth;
  const next = width === 0 ? null : width < FOLD_REM * rem ? 'fold' : width < WIDE_PX ? 'wide' : null;
  if (next === under) return;
  under = next;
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
    under = null;
  };
}

/** Whether the page is narrower than the line, as `@max-fold/page` and `@max-wide/page` ask it in CSS. Layout asks CSS; this is for the rest. */
export function usePageFolds(line: FoldLine = 'fold'): boolean {
  return useSyncExternalStore(subscribe, () => under === 'fold' || under === line, () => false);
}
