import { between, clamp, easeInOut, mix, smooth } from '../../../../lib/scene/easing';

/** A point of the map on the stage: `k` is the pixels a map unit takes there, `far` its distance. */
export interface Point {
  readonly x: number;
  readonly y: number;
  readonly k: number;
  readonly far: number;
}

export interface Stage {
  readonly width: number;
  readonly height: number;
  /** Where the headline over the map ends. */
  readonly textBottom: number;
}

export interface Camera {
  /** The map's own scale on this stage: 1 on a 1440 px wide window. */
  readonly scale: number;
  /** 0 on a wide stage, 1 on a tablet, where the view closes in on the pressed domain and its users. */
  readonly slim: number;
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

/** The part of the stage under the map, where the section's own line stands. */
export const FOOT = 70;
/** Where a one-line headline and its lead end; a longer one pushes the map down by the difference. */
const USUAL_TEXT_BOTTOM = 205;

/** When the pressed domain lights: everything after it is told in seconds from here. */
export const PRESSED = 2.3;

export function mapScale({ width, height }: Stage): number {
  return clamp(Math.min(width / 1440, (height - FOOT) / 900), 0.56, 1.45);
}

export const headlineBottom = ({ textBottom }: Stage): number => Math.max(USUAL_TEXT_BOTTOM, textBottom);

/** Low over the pressed domain, then up until the whole shop lies below, then in again on what is lit. */
export function cameraAt(t: number, stage: Stage): Camera {
  const { width, height } = stage;
  const scale = mapScale(stage);
  const up = easeInOut(between(t, 0.15, 2));
  const drift = smooth(between(t, 2.4, 5));
  const near = easeInOut(between(t, PRESSED, 3.6));
  const slim = clamp((1300 - width) / 480);
  const tilt = mix(0.5, 1, up) - 0.25 * near + 0.03 * drift;
  const turn = mix(-0.3, -0.03, up) + 0.03 * drift;
  // What the press lights lies to one side of the pressed domain: this brings the four of them to the page's middle.
  const aside = 310;
  return {
    scale,
    slim,
    lens: 1500 * scale,
    x: mix(-250, -6, up) - aside * near,
    y: mix(20, 8, up) + 6 * near,
    far: mix(1040, 1640, up) - mix(130, 430, slim) * near - 20 * drift,
    centreX: width / 2,
    centreY: (height - FOOT) * (mix(0.62, 0.555, up) + 0.02 * near) + (headlineBottom(stage) - USUAL_TEXT_BOTTOM) / 2,
    tiltSin: Math.sin(tilt),
    tiltCos: Math.cos(tilt),
    turnSin: Math.sin(turn),
    turnCos: Math.cos(turn),
  };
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

/** How much of the map shows at a point: it fades out under the headline and at the stage's edges. */
export function shownAt(point: Point | null, stage: Stage): number {
  if (!point) return 0;
  const { x, y } = point;
  const { width, height } = stage;
  return clamp((y - headlineBottom(stage) + 135) / 150) * clamp((height - y - 30) / 80) * clamp((x + 10) / 90) * clamp((width - x + 10) / 90);
}
