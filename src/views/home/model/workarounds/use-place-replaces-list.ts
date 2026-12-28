import { useRailWidth } from "@/shared/lib/preferences/rail-names";
import { useViewportBelow } from "@/shared/lib/use-viewport-below";

/** The workaround list (300) beside one place (352), with an inset of 24 around each card. */
const LIST_AND_PLACE_PX = 300 + 352 + 3 * 24;

/** Whether the map, less a chat of `chatWidthPx`, is too narrow for a workaround place beside the list. */
export const usePlaceReplacesList = (chatWidthPx: number): boolean => useViewportBelow(useRailWidth() + LIST_AND_PLACE_PX + chatWidthPx);
