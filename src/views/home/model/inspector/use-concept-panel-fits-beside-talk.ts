import { useRailWidth } from "@/shared/lib/preferences/rail-names";
import { useViewportBelow } from "@/shared/lib/use-viewport-below";

/** The concept's panel (352) with an inset of 12 on each side, and the least map that still shows the chosen concept among its neighbours. */
const PANEL_AND_MAP_PX = 352 + 2 * 12 + 360;

/** Whether the map, less a talk panel of `talkWidthPx`, has room for the chosen concept's panel beside it. */
export const useConceptPanelFitsBesideTalk = (talkWidthPx: number): boolean => !useViewportBelow(useRailWidth() + PANEL_AND_MAP_PX + talkWidthPx);
