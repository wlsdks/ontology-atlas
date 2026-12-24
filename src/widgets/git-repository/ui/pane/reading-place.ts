import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

/**
 * Where a person was reading in the right column, for as long as the app runs. Measured from the top of
 * the file and not of the column: the files above it are only guessed at until they are drawn again.
 */
export interface ReadingPlace {
  /** The file marked in the list then. With another one marked since, that one is wanted instead. */
  mark: string | null;
  /** `null` above the first file. */
  path: string | null;
  into: number;
}

const keyOf = (vaultPath: string, commit: string | null) => `${vaultPath}:git-reading:${commit ?? "uncommitted"}`;

/** The place in the uncommitted files, or in those of `commit`. */
export function readingPlace(vaultPath: string, commit: string | null) {
  const key = keyOf(vaultPath, commit);
  return {
    read: () => readArrivalMemory<ReadingPlace | null>(key) ?? null,
    keep: (place: ReadingPlace) => writeArrivalMemory(key, place),
    /** The person asked for the file or the commit anew, which begins at its top. */
    forget: () => writeArrivalMemory(key, null),
  };
}
