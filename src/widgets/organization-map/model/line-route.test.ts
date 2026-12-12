import { describe, expect, it } from 'vitest';

import { controlOf, createLineRouter, curvePoint, segmentDistance, segmentMeetsBox, ROUTE_SAMPLES, type LineRoute, type RouteBox, type RouteMark } from './line-route';
import type { MapPoint } from './organization-map-input';

const points: Record<string, MapPoint> = { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 200, y: 0 }, d: { x: 200, y: 200 } };
const positionOf = (slug: string) => points[slug];

/** A route for every link at once: the router run to the end, as the map does when it is not idle-sliced. */
function routeLines(...args: Parameters<typeof createLineRouter>): LineRoute[] {
  const router = createLineRouter(...args);
  router.step(() => true);
  return router.routes;
}
const mark = (owner: string, reach = 16): RouteMark => ({ owner, ...points[owner], reach });

/** The least distance from the drawn curve of `route` to `mark`, and whether it meets `box` grown by `clear`. */
function clearance(from: string, to: string, route: LineRoute, mark: RouteMark | null, box: RouteBox | null, clear: number) {
  const a = points[from];
  const b = points[to];
  const c = controlOf(a, b, route, { x: 0, y: 0 });
  let least = Infinity;
  let meets = false;
  let previous = a;
  for (let index = 1; index <= ROUTE_SAMPLES; index += 1) {
    const at = curvePoint(a, c, b, index / ROUTE_SAMPLES, { x: 0, y: 0 });
    if (mark) least = Math.min(least, segmentDistance(mark.x, mark.y, previous.x, previous.y, at.x, at.y));
    if (box && segmentMeetsBox(previous.x, previous.y, at.x, at.y, box.left - clear, box.top - clear, box.right + clear, box.bottom + clear)) meets = true;
    previous = at;
  }
  return { least, meets };
}

describe('routing a line clear of marks and words', () => {
  it('leaves a line straight when nothing stands in its way', () => {
    const [route] = routeLines([{ from: 'a', to: 'b' }], positionOf, [mark('a'), mark('b')], [], 4);
    expect(route).toMatchObject({ bend: 0, blocked: false });
  });

  it('bends a line round a mark it would cross, by at least the clearance past the mark', () => {
    const [route] = routeLines([{ from: 'a', to: 'b' }], positionOf, [mark('a'), mark('b'), mark('c', 20)], [], 4);
    expect(route.bend).not.toBe(0);
    expect(route.blocked).toBe(false);
    expect(clearance('a', 'b', route, mark('c', 20), null, 4).least).toBeGreaterThanOrEqual(24);
  });

  it('bends a line round a title box it would run behind, its own end’s title included', () => {
    const title: RouteBox = { owner: 'a', left: 30, top: -8, right: 150, bottom: 8 };
    const [route] = routeLines([{ from: 'a', to: 'b' }], positionOf, [mark('a'), mark('b')], [title], 4);
    expect(route.bend).not.toBe(0);
    expect(clearance('a', 'b', route, null, title, 4).meets).toBe(false);
  });

  it('parts two lines between the same pair, whichever way each runs, and draws a reversed line as the same curve', () => {
    const routes = routeLines([{ from: 'a', to: 'd' }, { from: 'd', to: 'a' }], positionOf, [mark('a'), mark('d')], [], 4);
    const first = controlOf(points.a, points.d, routes[0], { x: 0, y: 0 });
    const second = controlOf(points.d, points.a, routes[1], { x: 0, y: 0 });
    expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThan(20);
    const [alone] = routeLines([{ from: 'd', to: 'a' }], positionOf, [mark('a'), mark('d')], [], 4);
    const [forward] = routeLines([{ from: 'a', to: 'd' }], positionOf, [mark('a'), mark('d')], [], 4);
    expect(controlOf(points.d, points.a, alone, { x: 0, y: 0 })).toEqual(controlOf(points.a, points.d, forward, { x: 0, y: 0 }));
  });

  it('says a line is blocked when every candidate comes near something, and keeps the least bad', () => {
    const wall: RouteBox[] = [{ owner: 'w', left: 150, top: -2000, right: 250, bottom: 2000 }];
    const [route] = routeLines([{ from: 'a', to: 'b' }], positionOf, [mark('a'), mark('b')], wall, 4);
    expect(route.blocked).toBe(true);
  });

  it('routes a slice at a time, each line keeping the route it was given until its turn', () => {
    const kept: LineRoute = { along: 0.5, bend: 0.3, blocked: false };
    const links = [
      { from: 'a', to: 'b' },
      { from: 'a', to: 'd' },
    ];
    const router = createLineRouter(links, positionOf, [mark('a'), mark('b'), mark('c', 20), mark('d')], [], 4, [kept, kept]);
    expect(router.step(() => false)).toBe(false);
    expect(router.routes[0]).not.toBe(kept);
    expect(router.routes[1]).toBe(kept);
    expect(router.step(() => false)).toBe(true);
    expect(router.routes[1]).not.toBe(kept);
  });
});
