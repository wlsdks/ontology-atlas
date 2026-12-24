import { useEffect, useLayoutEffect, useRef, type RefObject, type Dispatch, type SetStateAction } from "react";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import type { LibraryIndexSegment } from "@/shared/lib/preferences/library-preferences";
import { usePaneArrival } from "../../lib/use-pane-arrival";
import {
  type LibrarySelection,
  type LibraryHomeSurface,
  librarySelectionFocusTarget,
} from "../library-selection";
import { INDEX_HOME_ROW_TEST_ID, OTHER_PLACE_MATCHES_TEST_ID } from "../index-column/index-home-row";
import type { useLibrarySources } from "../sources/use-library-sources";
import type { useLibraryWorkActivity } from "../turns/use-library-work-activity";

function indexHomeRow(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${INDEX_HOME_ROW_TEST_ID}"]`);
}

/** The row of the index's list that Tab would enter. */
function indexListStop(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="library-index-scroll"] [data-row-index][tabindex="0"]');
}

/** The key still held from the last press does not press `target` too; its release ends that. */
function ignoreHeldKey(target: HTMLElement): void {
  const released = new AbortController();
  target.addEventListener("keydown", (event) => {
    if (event.repeat) event.preventDefault();
    else released.abort();
  }, { signal: released.signal });
  window.addEventListener("keyup", () => released.abort(), { signal: released.signal });
}

export function useLibraryFocus({
  selected, answerThread, setSelected, homeSurface, isWriting,
  skipReaderFocusRef, placeSwitchFocusRef, indexSegment, sources, workActivity,
}: {
  selected: LibrarySelection;
  /** The question the open saved answer answers: another answer to it is the same page, not an arrival. */
  answerThread: string | null;
  setSelected: Dispatch<SetStateAction<LibrarySelection>>;
  homeSurface: LibraryHomeSurface;
  /** The editor stands in the open page's place, and Escape is its own to answer. */
  isWriting: boolean;
  skipReaderFocusRef: RefObject<boolean>;
  /** What held focus when the person switched between Wiki and Sources. */
  placeSwitchFocusRef: RefObject<Element | null>;
  indexSegment: LibraryIndexSegment;
  sources: ReturnType<typeof useLibrarySources>;
  workActivity: ReturnType<typeof useLibraryWorkActivity>;
}) {
  const { findOpen } = sources;
  const { localReviewVisible } = workActivity;
  const readerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (localReviewVisible) readerRef.current?.focus({ preventScroll: true });
  }, [localReviewVisible]);
  const paneBodyRef = useRef<HTMLDivElement | null>(null);
  usePaneArrival(
    paneBodyRef,
    localReviewVisible
      ? "local-review"
      : selected === null
        ? "home"
        : selected.kind === "wiki"
          ? `wiki:${answerThread ?? selected.slug}`
          : selected.kind === "source"
            ? `source:${selected.path}`
            : selected.kind,
  );
  const lastFocusedSelection = useRef<typeof selected | undefined>(undefined);
  useEffect(() => {
    if (lastFocusedSelection.current === undefined) {
      lastFocusedSelection.current = selected;
      return;
    }
    if (lastFocusedSelection.current === selected) return;
    lastFocusedSelection.current = selected;
    if (skipReaderFocusRef.current) {
      skipReaderFocusRef.current = false;
      return;
    }
    librarySelectionFocusTarget({
      selected,
      reader: readerRef.current,
      homeRow: indexHomeRow(),
    })?.focus({ preventScroll: true });
  }, [selected, skipReaderFocusRef]);

  // Each place draws its own index rows, so the pressed row is gone; a press that held no focus moves none.
  useLayoutEffect(() => {
    const pressed = placeSwitchFocusRef.current;
    placeSwitchFocusRef.current = null;
    if (!pressed || pressed.isConnected || document.activeElement !== document.body) return;
    const match = pressed.matches(`[data-testid="${OTHER_PLACE_MATCHES_TEST_ID}"]`) ? indexListStop() : null;
    const target = librarySelectionFocusTarget({
      selected: null,
      reader: readerRef.current,
      homeRow: match ?? indexHomeRow(),
    });
    if (!target) return;
    target.focus({ preventScroll: true });
    ignoreHeldKey(target);
    // Only the switch itself moves focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexSegment]);

  useScreenEscape(
    selected !== null && !localReviewVisible && !findOpen && !isWriting && homeSurface === null,
    () => setSelected(null),
  );

  return { readerRef, paneBodyRef, lastFocusedSelection };
}
