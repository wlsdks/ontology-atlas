import { useState } from 'react';

import { TEXT_SIZE_ROOT_PERCENT, useTextSize } from '@/shared/lib/preferences/text-size';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { DEFAULT_ROOT_FONT_PX } from '@/shared/ui/tokens/root-font-size';

/** The open document's panel, its width and its inset from the stage's edge: it grows with the reader's text size, so what keeps clear of it reads these. */
export const DOCUMENT_PANEL_WIDTH_REM = 24;
export const DOCUMENT_PANEL_INSET_REM = 1;

/** The window's width that holds the list, the map and the panel at the ordinary text size, as on the code map. */
const LIST_BESIDE_PANEL_FROM_PX = 1280;
const PANEL_COVER_REM = DOCUMENT_PANEL_WIDTH_REM + DOCUMENT_PANEL_INSET_REM;

/**
 * What the open panel covers at the stage's right, and whether the floating list stands beside it.
 * As on the code map, a window too small for both folds the list while a document is open; the
 * person can open it again for that document, and closing the panel brings it back.
 */
export function useMapRoom(selectedSlug: string | null, listNeeded: boolean) {
  const rem = (DEFAULT_ROOT_FONT_PX * TEXT_SIZE_ROOT_PERCENT[useTextSize()]) / 100;
  const cover = PANEL_COVER_REM * rem;
  // A wider panel asks for as much more window, so the map keeps the same room at every text size.
  const tight = useViewportBelow(LIST_BESIDE_PANEL_FROM_PX + cover - PANEL_COVER_REM * DEFAULT_ROOT_FONT_PX) && selectedSlug !== null;
  const [reopenedFor, setReopenedFor] = useState<string | null>(null);
  if (reopenedFor !== null && reopenedFor !== selectedSlug) setReopenedFor(null);
  return {
    rightCover: selectedSlug ? cover : 0,
    tight,
    listShown: !tight || listNeeded || reopenedFor === selectedSlug,
    reopenList: () => setReopenedFor(selectedSlug),
  };
}
