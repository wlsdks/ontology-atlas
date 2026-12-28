import { mix } from '../../../../lib/scene/easing';

/** A point of the map on the stage: `k` is the pixels a map unit takes there, `far` its distance. */
export interface Point {
  readonly x: number;
  readonly y: number;
  readonly k: number;
  readonly far: number;
}

/** What `project` needs of a camera: where it looks, how far away it is and how it is turned. */
export interface Camera {
  /** The pixels a map unit takes at the place it looks at. */
  readonly scale: number;
  readonly lens: number;
  readonly x: number;
  readonly y: number;
  readonly far: number;
  readonly centreX: number;
  readonly centreY: number;
  readonly tiltSin: number;
  readonly tiltCos: number;
  readonly turnSin: number;
  readonly turnCos: number;
}

/** A view of the map as it is chosen: which place stands where on the stage, how large, and from which side. */
export interface Shot {
  /** The place of the map that stands at `centreX`, `centreY`. */
  readonly x: number;
  readonly y: number;
  readonly centreX: number;
  readonly centreY: number;
  readonly scale: number;
  readonly turn: number;
  /** How tall the ground is drawn: 1 seen from straight above. */
  readonly flat: number;
  /** How much smaller what lies farther away gets. */
  readonly depth: number;
}

/** As far as the drawings of the map were made from. */
const FAR = 1500;

export const cameraOf = ({ x, y, centreX, centreY, scale, turn, flat, depth }: Shot): Camera => ({
  scale,
  lens: FAR * scale,
  far: FAR,
  x,
  y,
  centreX,
  centreY,
  tiltSin: flat,
  tiltCos: depth,
  turnSin: Math.sin(turn),
  turnCos: Math.cos(turn),
});

/** The view on its way from one shot to another. */
export function cameraBetween(from: Shot, to: Shot, share: number): Camera {
  const at = (of: keyof Shot) => mix(from[of], to[of], share);
  return cameraOf({ x: at('x'), y: at('y'), centreX: at('centreX'), centreY: at('centreY'), scale: at('scale'), turn: at('turn'), flat: at('flat'), depth: at('depth') });
}

/** Where a place of the map stands on the stage, or null for one behind the reader. */
export function project(camera: Camera, x: number, y: number, height = 0): Point | null {
  const dx = x - camera.x;
  const dy = y - camera.y;
  const across = camera.turnCos * dx - camera.turnSin * dy;
  const away = camera.turnSin * dx + camera.turnCos * dy;
  const far = camera.far + away * camera.tiltCos - height * camera.tiltSin;
  if (far < 160) return null;
  const k = camera.lens / far;
  return { x: camera.centreX + across * k, y: camera.centreY - (away * camera.tiltSin + height * camera.tiltCos) * k, k, far };
}
