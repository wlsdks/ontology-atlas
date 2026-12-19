import {
  resolveConstellationCandidate,
  type ConstellationCandidate,
  type SavedConstellation,
} from "@/features/saved-constellations";
import { compareText } from "@/shared/lib/locale-text/text-order";

/** A saved concept set as the View menu lists it, with the map ids its focus needs. */
export interface RecentConceptSet {
  saved: SavedConstellation;
  memberSlugs: ReadonlySet<string>;
}

function touchedAt(saved: SavedConstellation): string {
  return saved.folder.updatedAt ?? saved.folder.createdAt ?? "";
}

/**
 * The `limit` most recently saved sets, newest first (ISO times sort as text; an undated set
 * sorts last, in its folder order), each with the members still on the map. O(n log n + n·m).
 */
export function recentConceptSets(
  constellations: readonly SavedConstellation[],
  candidates: readonly ConstellationCandidate[],
  limit: number,
): RecentConceptSet[] {
  return [...constellations]
    .sort((a, b) => compareText(touchedAt(b), touchedAt(a)) || a.folder.order - b.folder.order)
    .slice(0, limit)
    .map((saved) => ({
      saved,
      memberSlugs: new Set(
        saved.items.flatMap((item) => {
          if (item.target.kind !== "ontology") return [];
          const resolution = resolveConstellationCandidate(item.target.uid, candidates);
          return resolution.status === "resolved" ? [resolution.candidate.mapId] : [];
        }),
      ),
    }));
}
