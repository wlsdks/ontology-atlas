import { useEffect, type RefObject } from 'react';

/**
 * What the window shows takes the focus as it comes, so its keys answer at once and no press is lost with
 * the button that led to it. After the dialog's own layout effect, which notes where focus goes back to.
 */
export function useFocusOnMount(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => ref.current?.focus({ preventScroll: true }), [ref]);
}
