import type { Box } from "../dial/dial-shapes";
import { collectCanvasObstacles, computeFreeArea, measureNameObstacles, type Rect } from "../interaction/free-area";

/** Where the arrange notice stands, in canvas px, and the widest it may wrap to. */
export interface NoticePlace {
  left: number;
  top: number;
  maxWidth: number;
}

/** The room kept between the notice and the free map's edge or any chrome. */
export const NOTICE_GAP_PX = 12;

/** The widest the notice's line runs before it wraps. */
export const NOTICE_MAX_WIDTH_PX = 640;

function overlaps(a: Box, b: Box): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/**
 * The notice centred across the free map, as high as it stands clear of every obstacle: the free
 * map's top, or just below an obstacle in its way. With no clear place it keeps the free map's
 * top. `size` is the notice as it last rendered. O(obstacles²).
 */
export function placeArrangeNotice(free: Box, obstacles: readonly Box[], size: { width: number; height: number }): NoticePlace {
  const maxWidth = Math.max(0, Math.min(NOTICE_MAX_WIDTH_PX, free.maxX - free.minX - NOTICE_GAP_PX * 2));
  const width = Math.min(size.width, maxWidth);
  const left = free.minX + (free.maxX - free.minX - width) / 2;
  const highest = free.minY + NOTICE_GAP_PX;
  const tops = [highest, ...obstacles.map((obstacle) => obstacle.maxY + NOTICE_GAP_PX)]
    .filter((top) => top >= highest)
    .sort((a, b) => a - b);
  const clear = tops.find((top) => {
    const box = { minX: left, maxX: left + width, minY: top, maxY: top + size.height };
    return box.maxY <= free.maxY - NOTICE_GAP_PX && !obstacles.some((obstacle) => overlaps(box, obstacle));
  });
  return { left, top: clear ?? highest, maxWidth };
}

/**
 * Measures `notice`'s place over `canvas` with what the camera and the names measure
 * (`free-area.ts`): the free map left by the panels, and as obstacles the panels, the edge
 * columns, the key and the tool row's controls. O(elements over the canvas).
 */
export function measureArrangeNoticePlace(canvas: Element, notice: Element): NoticePlace | null {
  const c = canvas.getBoundingClientRect();
  if (c.width <= 0 || c.height <= 0) return null;
  const canvasRect: Rect = { x: c.left, y: c.top, width: c.width, height: c.height };
  const panels = collectCanvasObstacles(canvas, canvasRect);
  const area = computeFreeArea(canvasRect, panels);
  const free = { minX: area.x - c.left, maxX: area.x + area.width - c.left, minY: area.y - c.top, maxY: area.y + area.height - c.top };
  const obstacles = [
    ...panels.map((panel) => ({ minX: panel.x - c.left, maxX: panel.x + panel.width - c.left, minY: panel.y - c.top, maxY: panel.y + panel.height - c.top })),
    ...measureNameObstacles(canvas, { left: true, right: true }, panels),
  ];
  const box = notice.getBoundingClientRect();
  return placeArrangeNotice(free, obstacles, { width: box.width, height: box.height });
}
