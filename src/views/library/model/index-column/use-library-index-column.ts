import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  firstLibraryIndexSegment,
  useLibraryIndexSegment,
  type LibraryIndexSegment,
} from "@/shared/lib/preferences/library-preferences";
import type { LibraryUiModel } from "@/features/library";

const INDEX_COLUMN_PX = 280;
// The gap between the two thresholds stops a one-pixel drag from flapping the index.
const FOLD_BELOW_READER_PX = 420;
const UNFOLD_AT_READER_PX = 460;

/**
 * Whether the index column stands folded beside a reader this wide. A folded column has given the
 * reader its width, so it returns only when the reader would still keep `UNFOLD_AT_READER_PX`.
 */
export function indexFoldsAt(readerWidthPx: number, folded: boolean): boolean {
  if (folded) return readerWidthPx - INDEX_COLUMN_PX < UNFOLD_AT_READER_PX;
  return readerWidthPx < FOLD_BELOW_READER_PX;
}

export function useLibraryIndexColumn({
  segment, model, holdsStrandedWords,
}: {
  segment: LibraryIndexSegment | undefined;
  model: LibraryUiModel;
  /** Unsaved words of a page whose file is gone: a folder that has them is not empty to the person. */
  holdsStrandedWords: boolean;
}) {
  const preferredSegment = useLibraryIndexSegment();
  const indexSegment = segment ?? preferredSegment
    ?? firstLibraryIndexSegment({ sources: model.sources.length, wikiPages: model.wikiPages.length });
  const [indexFolded, setIndexFolded] = useState(false);
  /*
   * Off until the first placement is laid out, so a window already too narrow opens folded rather
   * than folding in view. The first measure runs before paint; the observer's first report comes
   * after the layout that placed it, and only then may a change of fold move.
   */
  const [foldMoves, setFoldMoves] = useState(false);
  // State, not a ref: the reader mounts only after a folder opens, and the observer must attach then.
  const [readerEl, setReaderEl] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = readerEl;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observe = () => {
      const width = el.getBoundingClientRect().width;
      setIndexFolded((folded) => indexFoldsAt(width, folded));
    };
    observe();
    const observer = new ResizeObserver(() => {
      observe();
      setFoldMoves(true);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [readerEl]);

  const indexScrollRef = useRef<HTMLDivElement | null>(null);
  const [indexEdge, setIndexEdge] = useState({ top: false, bottom: false });
  const measureIndexEdges = useCallback(() => {
    const box = indexScrollRef.current;
    if (!box) return;
    const top = box.scrollTop > 1;
    const bottom = box.scrollTop < box.scrollHeight - box.clientHeight - 1;
    setIndexEdge((previous) =>
      previous.top === top && previous.bottom === bottom ? previous : { top, bottom },
    );
  }, []);
  const handleIndexScroll = useCallback(() => measureIndexEdges(), [measureIndexEdges]);
  useEffect(() => {
    const box = indexScrollRef.current;
    if (!box || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => measureIndexEdges());
    observer.observe(box);
    return () => observer.disconnect();
  }, [measureIndexEdges]);
  useEffect(() => {
    measureIndexEdges();
  }, [indexSegment, measureIndexEdges, model.sources.length, model.wikiPages.length]);

  const libraryIsEmpty = model.sources.length === 0 && model.wikiPages.length === 0 && !holdsStrandedWords;
  const wasEmpty = useRef<boolean | null>(null);
  useEffect(() => {
    const before = wasEmpty.current;
    wasEmpty.current = libraryIsEmpty;
    if (before !== true || libraryIsEmpty) return;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [libraryIsEmpty]);

  return {
    preferredSegment, indexSegment, indexFolded, foldMoves, readerEl, setReaderEl, indexScrollRef,
    indexEdge, setIndexEdge, measureIndexEdges, handleIndexScroll, libraryIsEmpty, wasEmpty,
  };
}
