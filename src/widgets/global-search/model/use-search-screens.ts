import { useMemo } from "react";
import { useTranslations } from "use-intl";
import { useMapAddress } from "@/entities/vault-session";
import { useDestinationsHere } from "@/features/mac-hand";
import { useProjectsDoorAddress } from "@/features/project-data-source";
import {
  DESTINATION_ADDRESS,
  destinationName,
  destinationsForVaultShape,
  EXAMPLE_DESTINATIONS,
  FOLDER_OPTIONAL_DESTINATIONS,
  type RailDestinationId,
} from "@/shared/config/destinations";
import { useDestinationsOnThisSystem } from "@/shared/lib/navigation/use-destinations-on-this-system";
import { withSearch, type AppAddress } from "@/shared/lib/navigation/app-address";
import { HOME_QUERY_KEYS } from "@/shared/lib/navigation/screen-searches";
import type { FolderShape } from "@/shared/lib/open-vault/open-vault-protocol";
import type searchWords from "@/messages/en/searchWidgets.json";
import type { SearchScreen } from "../lib/screen-matches";

type PlaceId = "conflicts" | "unverified" | "outside" | "workarounds";

/** Places a rail tile does not name: they stand inside the destination beside them. */
const PLACES: readonly { id: PlaceId; within: RailDestinationId; address: AppAddress }[] = [
  { id: "conflicts", within: "architecture", address: withSearch(DESTINATION_ADDRESS.architecture, { view: "conflicts" }) },
  { id: "unverified", within: "changes", address: DESTINATION_ADDRESS.unverified },
  { id: "outside", within: "map", address: withSearch(DESTINATION_ADDRESS.map, { [HOME_QUERY_KEYS.lens]: "outside" }) },
  { id: "workarounds", within: "map", address: withSearch(DESTINATION_ADDRESS.map, { [HOME_QUERY_KEYS.lens]: "workarounds" }) },
];

type ScreenWords = (typeof searchWords)["globalSearch"]["screens"]["words"];

/** Typed by the catalogue, so a screen without its words does not compile. */
const wordsKey = (id: RailDestinationId | PlaceId): `words.${keyof ScreenWords}` => `words.${id}`;

/**
 * The screens the open folder has, whether or not its rail draws a tile for them, as Automations has none
 * on a codebase; with no folder (`shape` null), the ones that need none.
 */
export function useSearchScreens(shape: FolderShape | null, isExample: boolean): readonly SearchScreen[] {
  const tRail = useTranslations("navRail");
  const t = useTranslations("searchWidgets.globalSearch.screens");
  const outsideTitle = useTranslations("topology.outside")("title");
  const projectsDoor = useProjectsDoorAddress();
  const mapAddress = useMapAddress();
  const ofFolder = useMemo(() => (isExample ? EXAMPLE_DESTINATIONS : shape ? destinationsForVaultShape(shape) : FOLDER_OPTIONAL_DESTINATIONS), [isExample, shape]);
  const shown = useDestinationsOnThisSystem(useDestinationsHere(ofFolder));
  return useMemo(() => {
    const wordsOf = (words: string) => words.split("|");
    const destinations = [...shown].map((id): SearchScreen => ({
      id,
      destination: id,
      address: (id === "projects" ? projectsDoor : id === "map" ? mapAddress : null) ?? DESTINATION_ADDRESS[id],
      name: tRail(destinationName(id)),
      words: wordsOf(t(wordsKey(id))),
    }));
    if (isExample || !shape) return destinations;
    const places = PLACES.filter(({ within }) => shown.has(within)).map(({ id, within, address }): SearchScreen => ({
      id,
      destination: within,
      address,
      // The lens is called what its own head says, in one message.
      name: id === "outside" ? outsideTitle : t(`names.${id}`),
      within: tRail(destinationName(within)),
      words: wordsOf(t(wordsKey(id))),
    }));
    return [...destinations, ...places];
  }, [shape, isExample, shown, projectsDoor, mapAddress, tRail, t, outsideTitle]);
}
