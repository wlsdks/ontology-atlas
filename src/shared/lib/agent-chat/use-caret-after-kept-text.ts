import { useLayoutEffect, type RefObject } from 'react';

/** Text a message field comes back with is written on at its end; a browser starts such a field at its front. */
export function useCaretAfterKeptText(inputRef: RefObject<HTMLTextAreaElement | null>): void {
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input) input.setSelectionRange(input.value.length, input.value.length);
  }, [inputRef]);
}
