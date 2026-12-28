import { sprite, type LightStop } from '../light';

/** A light of one colour that fades out evenly, strong enough to lie on the ground. */
const LILAC: readonly LightStop[] = [
  [0, 154, 162, 255, 0.5],
  [0.12, 154, 162, 255, 0.3],
  [0.3, 154, 162, 255, 0.13],
  [0.6, 154, 162, 255, 0.035],
  [1, 154, 162, 255, 0],
];
const WHITE: readonly LightStop[] = [
  [0, 223, 226, 255, 1],
  [0.08, 223, 226, 255, 0.8],
  [0.2, 223, 226, 255, 0.3],
  [0.5, 223, 226, 255, 0.06],
  [1, 223, 226, 255, 0],
];
const EMBER: readonly LightStop[] = [
  [0, 255, 206, 116, 0.95],
  [0.07, 250, 186, 84, 0.7],
  [0.2, 226, 142, 46, 0.4],
  [0.42, 168, 92, 26, 0.17],
  [0.7, 92, 46, 14, 0.045],
  [1, 60, 28, 8, 0],
];

export const makeGlows = () => ({ lilac: sprite(LILAC), white: sprite(WHITE), ember: sprite(EMBER, 512) });
export type Glows = ReturnType<typeof makeGlows>;

/** A round light lying on the ground is seen from the side, this much flatter than it is wide. */
export const ON_GROUND = 0.62;

export function drawGlow(paint: CanvasRenderingContext2D, glow: HTMLCanvasElement, x: number, y: number, radius: number, strength: number, flatness = 1) {
  if (strength <= 0.004) return;
  paint.globalAlpha = Math.min(1, strength);
  paint.drawImage(glow, x - radius, y - radius * flatness, radius * 2, radius * 2 * flatness);
}

/** One round, from its first point past its last, so no gap shows where it closes. */
export function circle(paint: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  paint.beginPath();
  paint.arc(x, y, radius, 0, 7);
}
