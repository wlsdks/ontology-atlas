import type { RailRoom } from '../model/kept-place';

const RAIL = '[data-testid="app-nav-rail"]';
const RAIL_FOOT = '[data-testid="app-nav-rail-utility-tier"]';
const RAIL_TILE = '[data-testid^="app-nav-rail-item-"]';
const MAP_LINE = '[data-testid="map-camera-line"]';

/** The rail as drawn now; null where the screen has none. O(tiles). */
export function readRailRoom(): RailRoom | null {
  const rail = document.querySelector(RAIL)?.getBoundingClientRect();
  const foot = document.querySelector(RAIL_FOOT);
  if (!rail || !foot || rail.width === 0) return null;
  const tiles = [...document.querySelectorAll(`${RAIL} ${RAIL_TILE}`)].filter((tile) => !foot.contains(tile));
  return {
    width: rail.width,
    lastTileBottom: Math.max(0, ...tiles.map((tile) => tile.getBoundingClientRect().bottom)),
    settingsTop: foot.getBoundingClientRect().top,
  };
}

export function readMapLineTop(): number | null {
  const line = document.querySelector(MAP_LINE)?.getBoundingClientRect();
  return line && line.height > 0 ? line.top : null;
}
