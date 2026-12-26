import { MORU_BODY, type Box, type MoruSize, type Point, type WindowSize } from './body';
import { feetReach } from './kept-place';

const CONTROL_GAP = 4;

/**
 * The point nearest `feet` where his body meets no control. Each control, grown by his body, is a box
 * his feet may not enter; the nearest free point has its x and its y either on one of those edges or
 * unmoved, so only those crossings are tried. O(c²) crossings against c controls, O(c³) at worst; a
 * crossing farther than the best one is skipped before it is tested.
 */
export function nearestClearSpot(feet: Point, size: MoruSize, window: WindowSize, controls: readonly Box[]): Point {
  const body = MORU_BODY[size];
  const reach = feetReach(size, window);
  const closed = controls.map((control) => ({
    left: Math.floor(control.left - body.width / 2 - CONTROL_GAP),
    right: Math.ceil(control.right + body.width / 2 + CONTROL_GAP),
    top: Math.floor(control.top - CONTROL_GAP),
    bottom: Math.ceil(control.bottom + body.height + CONTROL_GAP),
  }));
  const isClear = (x: number, y: number) =>
    !closed.some((box) => x > box.left && x < box.right && y > box.top && y < box.bottom);
  if (isClear(feet.x, feet.y)) return feet;

  const xs = [feet.x, ...closed.flatMap((box) => [box.left, box.right])].filter((x) => x >= reach.left && x <= reach.right);
  const ys = [feet.y, ...closed.flatMap((box) => [box.top, box.bottom])].filter((y) => y >= reach.top && y <= reach.bottom);
  let nearest = feet;
  let nearestDistance = Infinity;
  for (const x of xs) {
    for (const y of ys) {
      const distance = Math.hypot(x - feet.x, y - feet.y);
      if (distance < nearestDistance && isClear(x, y)) {
        nearest = { x, y };
        nearestDistance = distance;
      }
    }
  }
  return nearest;
}
