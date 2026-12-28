import { useCallback, useLayoutEffect, useRef, type FocusEvent } from 'react';

/** What a row leaves to press: at its end the menu, or the one press that stands there in the menu's place. */
const pressOf = (within: Element | null | undefined, end: 'first' | 'last') =>
  [...(within?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]') ?? [])].at(end === 'first' ? 0 : -1);

/**
 * Keeps the keyboard on its row where a press takes itself away: on the row's last press (or its `first`), else on the row that
 * took its place, else on that press of the whole. A row carries its id in `attribute`. Focus that went elsewhere stays there.
 */
export function useKeptRowFocus<T extends HTMLElement>(attribute: string, end: 'first' | 'last' = 'last') {
  const ref = useRef<T>(null);
  const held = useRef<{ element: Element; id: string | null; at: number } | null>(null);
  const hold = useCallback((element: Element) => {
    const row = element.closest(`[${attribute}]`);
    const rows = [...(ref.current?.querySelectorAll(`[${attribute}]`) ?? [])];
    held.current = row ? { element, id: row.getAttribute(attribute), at: rows.indexOf(row) } : null;
  }, [attribute]);

  useLayoutEffect(() => {
    const last = held.current;
    if (last === null || last.element.isConnected) return;
    held.current = null;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const rows = [...(ref.current?.querySelectorAll(`[${attribute}]`) ?? [])];
    const row = rows.find((one) => one.getAttribute(attribute) === last.id) ?? rows[Math.min(last.at, rows.length - 1)];
    (pressOf(row, end) ?? pressOf(ref.current, end))?.focus({ preventScroll: true });
  });

  return {
    ref,
    onFocus: (event: FocusEvent) => hold(event.target),
    onBlur: () => { held.current = null; },
  };
}
