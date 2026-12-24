import { useViewportBelow } from "@/shared/lib/use-viewport-below";

/** The rail (64) and the workaround list (300) beside one place (352), with an inset of 24 around each card. */
const LIST_AND_PLACE_PX = 64 + 300 + 352 + 3 * 24;

/** Whether the map, less a chat of `chatWidthPx`, is too narrow for a workaround place beside the list. */
export const usePlaceReplacesList = (chatWidthPx: number): boolean => useViewportBelow(LIST_AND_PLACE_PX + chatWidthPx);
