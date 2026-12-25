import { useCallback, useEffect, type RefObject } from 'react';

import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { snapScrollTop } from '@/shared/lib/agent-chat/composer-growth';

/**
 * Shows a sentence the app put in the composer from its beginning: from a chip (`prefill`) or handed
 * over from outside (`arrivals` counts those, such as "Ask the agent" on a queue row). Neither sends.
 */
export function useDraftSeating({ inputRef, seat, arrivals }: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  seat: (text: string) => void;
  arrivals: number;
}) {
  const focusIntent = useFocusIntent();
  /**
   * Caret at the end, view on the first line. `input.select()` would make the next keystroke erase the
   * chosen sentence and scroll to the last line, so `scrollTop` is snapped to the 20px line grid
   * (alignment, so it holds under reduced motion).
   */
  const seatDraft = useCallback((input: HTMLTextAreaElement) => {
    input.focus();
    const end = input.value.length;
    // APIs that may be missing in jsdom and older WebViews are called only when present.
    if (typeof input.setSelectionRange === 'function') input.setSelectionRange(end, end);
    const lineHeight = Number.parseFloat(window.getComputedStyle(input).lineHeight);
    input.scrollTop = snapScrollTop(0, lineHeight);
  }, []);

  /**
   * Focused in the press itself; seated once the commit that writes the value is done, as right
   * after `seat` React has not written it yet.
   */
  const prefill = useCallback(
    (text: string) => {
      seat(text);
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      focusIntent.step(() => {
        const current = inputRef.current;
        if (!current) return false;
        seatDraft(current);
        return true;
      });
    },
    [focusIntent, inputRef, seat, seatDraft],
  );

  // Focus and caret are DOM operations, so they happen after render: the value is already in by then.
  useEffect(() => {
    if (arrivals > 0 && inputRef.current) seatDraft(inputRef.current);
  }, [arrivals, seatDraft, inputRef]);

  return prefill;
}
