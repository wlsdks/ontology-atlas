import type { RouteBox, RouteMark } from './line-route';
import type { WorldBounds } from './map-camera';
import type { MapPoint, OrganizationMapDocument } from './organization-map-input';
import { hubBlockHeight, markRadius, markReach, TITLE_LINE, titleBox, titleSideOf, type HubSizeTokens, type WorldBox } from './title-box';

/** A family's pool of light in world units (see the painter's `MapPool`). */
export interface ScenePool {
  family: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  hue: number;
}

/** How far a pool reaches past its family's marks and titles, in world units. */
const POOL_PAD = 56;

/**
 * Each document's mark and title room where it is drawn now, in world units: what the lines keep
 * clear of, what the camera fits and what a family's pool lights. `titleWidth` measures a title's
 * room as the painter draws it. O(n).
 */
export function sceneRooms(
  documents: readonly OrganizationMapDocument[],
  positionOf: (slug: string) => MapPoint | null | undefined,
  tokens: HubSizeTokens,
  titleWidth: (document: OrganizationMapDocument) => number,
): { marks: RouteMark[]; boxes: RouteBox[] } {
  const marks: RouteMark[] = [];
  const boxes: RouteBox[] = [];
  const box: WorldBox = { left: 0, top: 0, right: 0, bottom: 0 };
  for (const document of documents) {
    const at = positionOf(document.slug);
    if (!at) continue;
    const reach = markReach(document, markRadius(document, tokens));
    marks.push({ owner: document.slug, x: at.x, y: at.y, reach });
    const height = document.type === 'unit' ? hubBlockHeight(document) : TITLE_LINE;
    titleBox(at, reach, titleWidth(document), height, titleSideOf(document), box);
    boxes.push({ owner: document.slug, left: box.left, top: box.top, right: box.right, bottom: box.bottom });
  }
  return { marks, boxes };
}

/** The box round every mark and title, or `null` with nothing drawn. */
export function sceneExtent(rooms: { marks: RouteMark[]; boxes: RouteBox[] }): WorldBounds | null {
  let extent: WorldBounds | null = null;
  const grow = (left: number, top: number, right: number, bottom: number) => {
    if (!extent) extent = { minX: left, minY: top, maxX: right, maxY: bottom };
    else {
      extent.minX = Math.min(extent.minX, left);
      extent.minY = Math.min(extent.minY, top);
      extent.maxX = Math.max(extent.maxX, right);
      extent.maxY = Math.max(extent.maxY, bottom);
    }
  };
  for (const mark of rooms.marks) grow(mark.x - mark.reach, mark.y - mark.reach, mark.x + mark.reach, mark.y + mark.reach);
  for (const box of rooms.boxes) grow(box.left, box.top, box.right, box.bottom);
  return extent;
}

/**
 * One pool per family, centred on the box round its documents' marks and titles and reaching
 * `POOL_PAD` past it, in the hue `hueOf` gives the family. O(n).
 */
export function scenePools(
  documents: readonly OrganizationMapDocument[],
  rooms: { marks: RouteMark[]; boxes: RouteBox[] },
  hueOf: ReadonlyMap<string, number>,
): ScenePool[] {
  const familyOf = new Map(documents.map((document) => [document.slug, document.family ?? null]));
  const bounds = new Map<string, WorldBounds>();
  const grow = (owner: string, left: number, top: number, right: number, bottom: number) => {
    const family = familyOf.get(owner);
    if (!family || !hueOf.has(family)) return;
    const box = bounds.get(family);
    if (!box) bounds.set(family, { minX: left, minY: top, maxX: right, maxY: bottom });
    else {
      box.minX = Math.min(box.minX, left);
      box.minY = Math.min(box.minY, top);
      box.maxX = Math.max(box.maxX, right);
      box.maxY = Math.max(box.maxY, bottom);
    }
  };
  for (const mark of rooms.marks) grow(mark.owner, mark.x - mark.reach, mark.y - mark.reach, mark.x + mark.reach, mark.y + mark.reach);
  for (const box of rooms.boxes) grow(box.owner, box.left, box.top, box.right, box.bottom);
  const pools: ScenePool[] = [];
  for (const [family, box] of bounds) {
    pools.push({
      family,
      cx: (box.minX + box.maxX) / 2,
      cy: (box.minY + box.maxY) / 2,
      rx: (box.maxX - box.minX) / 2 + POOL_PAD,
      ry: (box.maxY - box.minY) / 2 + POOL_PAD,
      hue: hueOf.get(family) ?? 0,
    });
  }
  return pools;
}
