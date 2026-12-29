import { useCallback, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/** On the list and on the content of a page of both: which of the two a page narrower than the fold line leaves out. */
export const FOLDED_AWAY = '@max-fold/page:hidden';
/** The same for a page whose content needs the whole width of a small window. */
export const FOLDED_AWAY_WIDE = '@max-wide/page:hidden';

export interface FoldedList {
  /** On a narrow page the list stands where the content would. */
  isShown: boolean;
  toggle: () => void;
  /** Now, so that what follows in the same press finds the pane laid out. */
  showList: () => void;
  showContent: () => void;
  /** On the list: a press on one of its rows brings the content. The arrow keys press nothing, so they stay in it. */
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Which of a page's list and its content a narrow page shows. A wide page shows both and never asks.
 * `rows` finds a row of the list; without content the list stands, and `readsUnchosen` says the
 * content can be read with nothing chosen: the list stands only until it is put away. A new `result`,
 * what a press just came to, is said over the list and brings it.
 */
export function useFoldedList(hasContent: boolean, rows: string, { readsUnchosen = false, result = null }: { readsUnchosen?: boolean; result?: object | null } = {}): FoldedList {
  const [isAsked, setAsked] = useState<boolean | null>(result === null ? null : true);
  const [lastResult, setLastResult] = useState(result);
  if (result !== lastResult) {
    setLastResult(result);
    if (result !== null) setAsked(true);
  }
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const show = useCallback((list: boolean) => {
    // On a wide page both stand, and nothing is asked.
    if (list && buttonRef.current?.offsetParent == null) return;
    const held = document.activeElement;
    flushSync(() => setAsked(list));
    // The row that was pressed is gone with its list, and the focus would fall to the page's start.
    if (!list && held instanceof HTMLElement && held.offsetParent === null) buttonRef.current?.focus({ preventScroll: true });
  }, []);
  const isShown = hasContent ? isAsked === true : !readsUnchosen || isAsked !== false;
  const toggle = useCallback(() => setAsked(!isShown), [isShown]);
  const showList = useCallback(() => show(true), [show]);
  const showContent = useCallback(() => show(false), [show]);
  const onClickCapture = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if ((event.target as Element).closest(rows)) showContent();
    },
    [rows, showContent],
  );
  return { isShown, toggle, showList, showContent, onClickCapture, buttonRef };
}
