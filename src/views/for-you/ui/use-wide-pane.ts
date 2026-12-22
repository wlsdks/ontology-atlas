import { useLayoutEffect, useState, type RefObject } from 'react';

/** The container width the page's two columns begin at: the `@min-[1101px]/for-you` of every pane. */
const WIDE_PANE_PX = 1101;

/**
 * Whether the pane is wide enough for two columns, for the one part whose scroll area depends on it.
 * Styles alone decide every other size. Without a size observer the pane counts as wide.
 */
export function useWidePane(ref: RefObject<HTMLElement | null>): boolean {
  const [wide, setWide] = useState(true);
  useLayoutEffect(() => {
    const pane = ref.current;
    if (!pane || typeof ResizeObserver === 'undefined') return undefined;
    const check = () => setWide(pane.clientWidth >= WIDE_PANE_PX);
    const observer = new ResizeObserver(check);
    observer.observe(pane);
    check();
    return () => observer.disconnect();
  }, [ref]);
  return wide;
}
