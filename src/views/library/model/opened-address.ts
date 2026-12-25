import { useCallback, useEffect, useLayoutEffect, useRef, type SetStateAction } from "react";

import { closeKeepingUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import type { LibrarySearch } from "@/shared/lib/navigation/screen-searches";
import type { LibraryIndexSegment } from "@/shared/lib/preferences/library-preferences";

import type { LibrarySelection } from "./library-selection";

/** What the address says is open: a source (`source`, with the cited place in `at`), a page, the check results or the wiki's log. */
export function openedOfSearch({ source, at, page, view }: LibrarySearch): LibrarySelection {
  if (source) return { kind: "source", path: source, ...(at ? { anchor: at } : {}) };
  if (page) return { kind: "wiki", slug: page };
  if (view === "log") return { kind: "log" };
  return view === "checks" ? { kind: "report" } : null;
}

/** The address keys that name `opened`; every other one of them is cleared. */
export function searchOfOpened(opened: LibrarySelection): Pick<LibrarySearch, "source" | "at" | "page" | "view"> {
  return {
    source: opened?.kind === "source" ? opened.path : undefined,
    at: opened?.kind === "source" ? opened.anchor : undefined,
    page: opened?.kind === "wiki" ? opened.slug : undefined,
    view: opened?.kind === "report" ? "checks" : opened?.kind === "log" ? "log" : undefined,
  };
}

const keyOf = (opened: LibrarySelection) => JSON.stringify(searchOfOpened(opened));

/** The place an opened thing stands in; the home stands in the place the person is in. */
function placeOf(opened: LibrarySelection, place: LibraryIndexSegment): LibraryIndexSegment {
  if (!opened) return place;
  return opened.kind === "source" ? "sources" : "wiki";
}

/** Opens something, in its own place or the one named; `null` is the home. */
export type OpenInLibrary = (next: SetStateAction<LibrarySelection>, inPlace?: LibraryIndexSegment) => void;

/** Writes the place and what is open in it to the address. */
export type GoTo = (to: { place: LibraryIndexSegment; opened: LibrarySelection }, options: { replace: boolean }) => Promise<unknown>;

/**
 * What is open in the Wiki, and the address that names it: each thing opened is a step Back returns
 * from. An address that names a place alone is that place's home; one that names neither, as the
 * rail's, gives back what this folder had open last. Something a step names that has left the folder
 * reads as the home.
 */
export function useOpenedInAddress({ rootPath, search, place, isRead, holds, goTo }: {
  rootPath: string | null;
  search: LibrarySearch;
  place: LibraryIndexSegment;
  /** The folder is read whole, so what it does not list is not there. */
  isRead: boolean;
  holds: (opened: NonNullable<LibrarySelection>) => boolean;
  goTo: GoTo;
}): [LibrarySelection, OpenInLibrary] {
  const [selected, keep] = useArrivalMemory<LibrarySelection>(rootPath && `${rootPath}:library-open`, null);
  const latest = useRef(selected);
  useLayoutEffect(() => { latest.current = selected; }, [selected]);
  const now = useRef({ place, goTo, search });
  useLayoutEffect(() => { now.current = { place, goTo, search }; });
  /** The address this page asked for and has not seen yet: an older one on its way is not a step back. */
  const asked = useRef<string | null>(null);
  const goNow = useCallback((opened: LibrarySelection, replace: boolean, inPlace?: LibraryIndexSegment) => {
    const key = keyOf(opened);
    asked.current = key;
    void now.current.goTo({ place: inPlace ?? placeOf(opened, now.current.place), opened }, { replace }).finally(() => {
      if (asked.current === key) asked.current = null;
    });
  }, []);
  const open = useCallback<OpenInLibrary>((next, inPlace) => {
    const before = latest.current;
    const opened = typeof next === "function" ? next(before) : next;
    const isOtherPlace = inPlace !== undefined && inPlace !== now.current.place;
    const leaves = isOtherPlace || keyOf(opened) !== keyOf(before);
    const show = () => {
      latest.current = opened;
      keep(opened);
      if (leaves) goNow(opened, false, inPlace);
    };
    // What is open changes before the address does, so a page that holds the only copy of someone's words is asked about here.
    if (leaves) closeKeepingUnsavedText(show);
    else show();
  }, [goNow, keep]);

  /** The thing a step named, until the folder says whether it is still there. */
  const unproven = useRef<string | null>(null);
  const addressKey = keyOf(openedOfSearch(search));
  const seenRoot = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (rootPath === null) return;
    const isOtherFolder = seenRoot.current !== null && seenRoot.current !== rootPath;
    seenRoot.current = rootPath;
    if (isOtherFolder) {
      if (keyOf(latest.current) !== addressKey) goNow(latest.current, true);
      return;
    }
    if (asked.current !== null) {
      if (asked.current === addressKey) asked.current = null;
      return;
    }
    if (keyOf(latest.current) === addressKey) return;
    const named = openedOfSearch(now.current.search);
    if (named === null && now.current.search.tab === undefined) {
      goNow(latest.current, true);
      return;
    }
    latest.current = named;
    keep(named);
    unproven.current = named === null ? null : addressKey;
  }, [addressKey, goNow, keep, rootPath, search.tab]);
  useEffect(() => {
    if (!isRead || unproven.current === null) return;
    const opened = latest.current;
    const isNamed = opened !== null && keyOf(opened) === unproven.current;
    unproven.current = null;
    if (!isNamed || holds(opened)) return;
    latest.current = null;
    keep(null);
    goNow(null, true);
  }, [goNow, holds, isRead, keep, selected]);

  return [selected, open];
}
