import { useEffect, useLayoutEffect, type RefObject } from 'react';

import { useFocusIntent } from '../focus-intent/use-focus-intent';
import { chatTextSize } from '../preferences/text-size';
import { composerGrowth, composerMaxRows, snapScrollTop } from './composer-growth';

/** The box as high as its words, up to its share of the panel; past that it scrolls by whole lines. */
export function useComposerSizing({
  draft,
  inputRef,
  mirrorRef,
  panelRef,
  composerFocusRequest,
  minRows,
}: {
  draft: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  mirrorRef: RefObject<HTMLTextAreaElement | null>;
  panelRef: RefObject<HTMLElement | null>;
  composerFocusRequest: number;
  /** The lines it is high while it holds none. */
  minRows?: number;
}) {
  const textSize = chatTextSize.use();
  useLayoutEffect(() => {
    const input = inputRef.current;
    const mirror = mirrorRef.current;
    if (!input || !mirror) return;
    mirror.value = draft;
    const style = window.getComputedStyle(input);
    const lineHeight = Number.parseFloat(style.lineHeight);
    const growth = composerGrowth(
      {
        lineHeight,
        paddingBlock: Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom),
        borderBlock:
          Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth),
        contentHeight: mirror.scrollHeight,
      },
      composerMaxRows(panelRef.current?.clientHeight ?? 0, lineHeight),
      minRows,
    );

    if (!growth) return;
    input.style.height = `${growth.height}px`;
    input.scrollTop = snapScrollTop(input.scrollTop, lineHeight);
  }, [draft, textSize, minRows, inputRef, mirrorRef, panelRef]);

  // Each request lands once the commit that asked for it, and any focus return it set off, is done.
  const focusIntent = useFocusIntent();
  useEffect(() => {
    if (composerFocusRequest === 0) return;
    focusIntent.focus(inputRef, { preventScroll: true });
  }, [composerFocusRequest, focusIntent, inputRef]);
}
