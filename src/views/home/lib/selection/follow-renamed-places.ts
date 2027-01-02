import type { HomeRouteState } from "../../model/route-state/url-state";

type NamedPlaces = Pick<HomeRouteState, "selectedSlug" | "expandedParents" | "realmSlug" | "pathSourceSlug" | "pathTargetSlug">;
type Left = Omit<NamedPlaces, "expandedParents"> & { expandedParents: readonly string[] };

/**
 * What the map's address names, with each concept whose file was renamed called by its new id; `null`
 * where the address names none. `renamedTo` answers only for a concept the folder no longer holds.
 */
export function followRenamedPlaces(
  { selectedSlug, expandedParents, realmSlug, pathSourceSlug, pathTargetSlug }: Left,
  renamedTo: (slug: string) => string | null,
): NamedPlaces | null {
  let anyRenamed = false;
  const now = <Slug extends string | null>(slug: Slug): Slug | string => {
    const renamed = slug === null ? null : renamedTo(slug);
    if (renamed === null) return slug;
    anyRenamed = true;
    return renamed;
  };
  const places: NamedPlaces = {
    selectedSlug: now(selectedSlug),
    expandedParents: expandedParents.map(now),
    realmSlug: now(realmSlug),
    pathSourceSlug: now(pathSourceSlug),
    pathTargetSlug: now(pathTargetSlug),
  };
  return anyRenamed ? places : null;
}
