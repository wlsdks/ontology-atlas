import { useEffect, useRef, useState, type RefObject } from "react";
import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import type { LibrarySelection } from "../library-selection";
import type { ReaderLanding } from "./reader-landing";

const placeKey = (folder: string) => `${folder}:library-reading`;

/**
 * Where the next painted page should stand. It starts as the place the open page was left at, so the
 * rail comes back to the line being read as Back does; a page opened later starts at its top.
 */
export function useReaderLanding(folder: string | null, selected: LibrarySelection): RefObject<ReaderLanding | null> {
  const [left] = useState(() => {
    const place = folder === null ? undefined : readArrivalMemory<{ slug: string; top: number }>(placeKey(folder));
    return place && selected?.kind === "wiki" && selected.slug === place.slug ? place : null;
  });
  return useRef<ReaderLanding | null>(left);
}

/** Remembers how far the open page is read, for the app's run. */
export function useKeptReadingPlace(folder: string | null, slug: string | null, scrollRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || folder === null || slug === null) return;
    const keep = () => writeArrivalMemory(placeKey(folder), { slug, top: scroller.scrollTop });
    scroller.addEventListener("scroll", keep, { passive: true });
    return () => scroller.removeEventListener("scroll", keep);
  }, [folder, slug, scrollRef]);
}
