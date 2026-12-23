import { useCallback, useState } from "react";

import type { LibrarySourceRow } from "@/entities/docs-vault";
import type { TauriSourceImportResult } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";
import type { LibraryIndexSegment } from "@/shared/lib/preferences/library-preferences";

import type { LibrarySelection } from "../library-selection";

/** One source that came in with the last Add, and the name it was picked under when it had to be renamed. */
export interface AddedSource {
  path: string;
  name: string;
  renamedFrom: string | null;
}

/** The copies that landed, in the order they were picked. */
export function addedSources(results: readonly TauriSourceImportResult[]): AddedSource[] {
  return results.flatMap((row) => {
    if (row.relativePath === null || row.status === "duplicate" || row.status === "failed") return [];
    const name = row.relativePath.split("/").pop() ?? row.relativePath;
    return [{ path: row.relativePath, name, renamedFrom: row.status === "renamed" ? row.pickedName.normalize("NFC") : null }];
  });
}

/** The added files a page can be written from now, in the order they came in. */
export function addedToWrite(added: readonly AddedSource[], sources: readonly LibrarySourceRow[]): LibrarySourceRow[] {
  const listed = new Map(sources.map((row) => [row.path, row] as const));
  return added.flatMap(({ path }) => {
    const row = listed.get(path);
    return row?.needsCompile ? [row] : [];
  });
}

interface Arrival {
  added: AddedSource[];
  marked: ReadonlySet<string>;
  /**
   * `opening` until the first added source is on screen, `gone` once anything else is. `unseen` when
   * nothing opened: the rows stay marked until the person has been to Sources and left it.
   */
  band: "opening" | "unseen" | "shown" | "gone";
}

const NOTHING_MARKED: ReadonlySet<string> = new Set();

/**
 * What the last Add brought in. Its rows are marked until the person leaves Sources, and `band`, what
 * the reader says about it, holds only while the first of them is open and nothing else was.
 */
export function useJustAdded(place: LibraryIndexSegment, opened: LibrarySelection): {
  marked: ReadonlySet<string>;
  band: readonly AddedSource[] | null;
  arrive: (added: AddedSource[]) => void;
  /** Marks the rows alone, for a copy that ended while the person was reading something. */
  mark: (added: AddedSource[]) => void;
} {
  const [arrival, setArrival] = useState<Arrival | null>(null);
  const arrive = useCallback((added: AddedSource[]) => {
    setArrival({ added, marked: new Set(added.map((one) => one.path)), band: "opening" });
  }, []);
  const mark = useCallback((added: AddedSource[]) => {
    setArrival({ added, marked: new Set(added.map((one) => one.path)), band: "unseen" });
  }, []);
  const isFirstOpen = arrival !== null && opened?.kind === "source" && opened.path === arrival.added[0]?.path;
  if (arrival?.band === "unseen" && place === "sources") setArrival({ ...arrival, band: "gone" });
  else if (arrival && arrival.band !== "opening" && arrival.band !== "unseen" && place !== "sources") setArrival(null);
  else if (arrival?.band === "opening" && isFirstOpen && place === "sources") setArrival({ ...arrival, band: "shown" });
  else if (arrival?.band === "shown" && !isFirstOpen) setArrival({ ...arrival, band: "gone" });
  return {
    marked: arrival?.marked ?? NOTHING_MARKED,
    band: arrival && arrival.band === "shown" && isFirstOpen ? arrival.added : null,
    arrive,
    mark,
  };
}
