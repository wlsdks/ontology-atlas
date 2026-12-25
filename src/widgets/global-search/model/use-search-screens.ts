import { useMemo } from "react";
import { useTranslations } from "use-intl";
import { useMapAddress } from "@/entities/vault-session";
import { useProjectsDoorAddress } from "@/features/project-data-source";
import {
  DESTINATION_ADDRESS,
  destinationsForVaultShape,
  EXAMPLE_DESTINATIONS,
  FOLDER_OPTIONAL_DESTINATIONS,
  type DestinationId,
} from "@/shared/config/destinations";
import { withSearch, type AppAddress } from "@/shared/lib/navigation/app-address";
import { HOME_QUERY_KEYS } from "@/shared/lib/navigation/screen-searches";
import type { FolderShape } from "@/shared/lib/open-vault/open-vault-protocol";
import type { SearchScreen } from "../lib/screen-matches";

type PlaceId = "conflicts" | "unverified" | "workarounds";

/** Places a rail tile does not name: they stand inside the destination beside them. */
const PLACES: readonly { id: PlaceId; within: DestinationId; address: AppAddress }[] = [
  { id: "conflicts", within: "architecture", address: withSearch(DESTINATION_ADDRESS.architecture, { view: "conflicts" }) },
  { id: "unverified", within: "changes", address: DESTINATION_ADDRESS.unverified },
  { id: "workarounds", within: "map", address: withSearch(DESTINATION_ADDRESS.map, { [HOME_QUERY_KEYS.lens]: "workarounds" }) },
];

/**
 * The screens the open folder has, whether or not its rail draws a tile for them, as Automations has none
 * on a codebase; with no folder (`shape` null), the ones that need none.
 */
export function useSearchScreens(shape: FolderShape | null, isExample: boolean): readonly SearchScreen[] {
  const tRail = useTranslations("navRail");
  const t = useTranslations("searchWidgets.globalSearch.screens");
  const projectsDoor = useProjectsDoorAddress();
  const mapAddress = useMapAddress();
  return useMemo(() => {
    const shown = isExample ? EXAMPLE_DESTINATIONS : shape ? destinationsForVaultShape(shape) : FOLDER_OPTIONAL_DESTINATIONS;
    const wordsOf = (words: string) => words.split("|");
    const railName = (id: DestinationId) => tRail(id === "organizationMap" ? "map" : id === "unverified" ? "changes" : id);
    const destinations = [...shown].map((id): SearchScreen => ({
      id,
      destination: id,
      address: (id === "projects" ? projectsDoor : id === "map" ? mapAddress : null) ?? DESTINATION_ADDRESS[id],
      name: railName(id),
      words: id === "docs" || id === "mcp" || id === "unverified" ? [] : wordsOf(t(`words.${id}`)),
    }));
    if (isExample || !shape) return destinations;
    const places = PLACES.filter(({ within }) => shown.has(within)).map(({ id, within, address }): SearchScreen => ({
      id,
      destination: within,
      address,
      name: t(`names.${id}`),
      within: railName(within),
      words: wordsOf(t(`words.${id}`)),
    }));
    return [...destinations, ...places];
  }, [shape, isExample, projectsDoor, mapAddress, tRail, t]);
}
