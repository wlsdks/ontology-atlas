import { mix } from '../../../lib/scene/easing';

/** What the openings draw their light with: off-screen canvases, one amber light and the grain over it. */

export type LightStop = readonly [at: number, red: number, green: number, blue: number, alpha: number];

/** A hot light: nearly white at its heart, amber, then ember, so it is never one hue fading out. */
export const HOT: readonly LightStop[] = [
  [0, 255, 244, 214, 1],
  [0.05, 255, 226, 150, 0.86],
  [0.13, 252, 192, 78, 0.55],
  [0.27, 226, 142, 40, 0.27],
  [0.48, 160, 86, 22, 0.105],
  [0.74, 92, 46, 14, 0.03],
  [1, 60, 28, 8, 0],
];

export const RADIAN = Math.PI / 180;

/** The scenes draw at most this many device pixels to one of the page's. */
const DENSEST = 2;
const density = () => Math.min(DENSEST, window.devicePixelRatio || 1);

export function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const found = canvas.getContext('2d');
  if (!found) throw new Error('This browser draws no 2D canvas');
  return found;
}

export function offscreen(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

export function ramp(gradient: CanvasGradient, strength = 1, stops: readonly LightStop[] = HOT): CanvasGradient {
  for (const [at, red, green, blue, alpha] of stops) gradient.addColorStop(at, `rgba(${red},${green},${blue},${(alpha * strength).toFixed(4)})`);
  return gradient;
}

/** A round light as a picture, so a frame only places it. */
export function sprite(stops: readonly LightStop[], size = 256): HTMLCanvasElement {
  const canvas = offscreen(size, size);
  const draw = context(canvas);
  const middle = size / 2;
  draw.fillStyle = ramp(draw.createRadialGradient(middle, middle, 0, middle, middle, middle), 1, stops);
  draw.fillRect(0, 0, size, size);
  return canvas;
}

/** A canvas as large as its stage, in the page's pixels, and the device pixels drawn for each. */
export interface StageBox {
  width: number;
  height: number;
  dpr: number;
}

export const NO_BOX: StageBox = { width: 0, height: 0, dpr: 0 };

/** Fits a canvas to its stage; the same box comes back while nothing changed, so a caller can compare it. */
export function fit(canvas: HTMLCanvasElement, stage: HTMLElement, last: StageBox): StageBox {
  const { width, height } = stage.getBoundingClientRect();
  const dpr = density();
  if (last.width === width && last.height === height && last.dpr === dpr) return last;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  return { width, height, dpr };
}

const GRAIN_PX = 192;
const GRAIN_ALPHA = 6;

/**
 * Lays fine grain over a canvas, which breaks the steps an 8-bit screen shows as rings in soft light.
 * It never changes, so it is a still layer above the canvas and costs a frame nothing.
 */
export function layGrain(over: HTMLCanvasElement): void {
  const canvas = offscreen(GRAIN_PX, GRAIN_PX);
  const draw = context(canvas);
  const image = draw.createImageData(GRAIN_PX, GRAIN_PX);
  // A fixed seed: the picture is the same on every visit and in every capture.
  let seed = 9;
  for (let at = 0; at < image.data.length; at += 4) {
    seed = (seed * 16807) % 2147483647;
    image.data.fill((seed >> 9) & 1 ? 255 : 0, at, at + 3);
    image.data[at + 3] = (((seed >> 15) % 256) / 256) * GRAIN_ALPHA;
  }
  draw.putImageData(image, 0, 0);
  const grain = document.createElement('div');
  grain.setAttribute('aria-hidden', 'true');
  grain.style.cssText = `position:absolute;inset:0;pointer-events:none;background:url(${canvas.toDataURL()}) 0 0/${GRAIN_PX / density()}px`;
  over.after(grain);
}

export type Rgb = readonly [red: number, green: number, blue: number];

/** A colour on the way from one to another. */
export const mixColor = (from: Rgb, to: Rgb, share: number): string => `rgb(${from.map((part, at) => Math.round(mix(part, to[at]!, share))).join(',')})`;
