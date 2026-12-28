import { cameraAt, project, shownAt, type Camera, type Point, type Stage } from './camera';
import { awake, litAt, stepBack, type FocusLight, type Lit } from './lighting';
import type { Place, ShopMap } from './places';

/** One instant of the map, worked out once and read by everything that paints it. */
export interface Frame {
  readonly t: number;
  readonly stage: Stage;
  readonly shop: ShopMap;
  readonly camera: Camera;
  readonly lights: readonly FocusLight[];
  /** How far everything unlit has stepped back. */
  readonly back: number;
  /* By the place's index from here on. */
  readonly at: readonly (Point | null)[];
  readonly seen: readonly number[];
  readonly awake: readonly number[];
  readonly lit: readonly Lit[];
}

export function frameAt(t: number, stage: Stage, shop: ShopMap, pressed: Place, lights: readonly FocusLight[]): Frame {
  const camera = cameraAt(t, stage);
  const at = shop.places.map(({ x, y }) => project(camera, x, y));
  return {
    t,
    stage,
    shop,
    camera,
    lights,
    back: stepBack(lights),
    at,
    seen: at.map((point) => shownAt(point, stage)),
    awake: shop.places.map((place) => awake(t, place, pressed)),
    lit: shop.places.map((place) => litAt(place, lights)),
  };
}
