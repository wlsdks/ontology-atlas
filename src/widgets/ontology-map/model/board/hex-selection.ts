import type { HexBoardLayout } from "./hex-board-shapes";

/**
 * The tile that shows a chosen concept: its own, or for a component, which has none, the tile of
 * the capability that holds it. A concept no tile shows stays as chosen. O(tiles + components).
 */
export function tileStandingFor(
  layout: Pick<HexBoardLayout, "byId" | "capabilities"> | null,
  chosenId: string | null,
): string | null {
  if (!layout || chosenId === null || layout.byId.has(chosenId)) return chosenId;
  return layout.capabilities.find((tile) => tile.elementIds.includes(chosenId))?.id ?? chosenId;
}
