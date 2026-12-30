import { frameTween } from '@/shared/lib/scheduling/frame-loop';
import { glide, LIGHT_MS, lightBetween, NO_LIGHT, type Light } from './light';

/** Drawn at a quarter of the picture's size: the dark has no edge that a larger one would show better. */
const SHARE = 4;
/** Laid on the picture as a colour burn, this darkens its grounds and leaves the ink of its words. */
// eslint-disable-next-line no-restricted-syntax -- a canvas reads no CSS variable
const DARK = 'rgb(237, 237, 237)';
/** For a scene whose window is mostly the app's warm grey, which an even dark turns brown. */
// eslint-disable-next-line no-restricted-syntax -- a canvas reads no CSS variable
export const COOLER_DARK = 'rgb(236, 237, 238)';
/** The lit place is a little larger than what it is about, with a soft edge. */
const ROOM = 10;
const CORNER = 16;
const SOFT = 52;
/** A shadow alone draws a soft edge, so the shape that casts it stands far outside. */
const FAR = 4000;

export interface Lamp {
  turnTo(light: Light, atOnce?: boolean): void;
  resize(width: number, height: number): void;
  stop(): void;
}

/** Draws the light on a canvas over a picture, and moves it. */
export function createLamp(canvas: HTMLCanvasElement, dark = DARK): Lamp {
  const context = canvas.getContext('2d');
  let shown = NO_LIGHT;
  let stopMoving = () => {};

  const paint = (light: Light) => {
    shown = light;
    if (!context) return;
    context.globalCompositeOperation = 'source-over';
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (light.dark <= 0) return;
    context.shadowColor = 'transparent';
    context.globalAlpha = light.dark;
    context.fillStyle = dark;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'destination-out';
    context.shadowBlur = SOFT / SHARE;
    context.shadowOffsetX = FAR;
    context.fillStyle = '#000';
    for (const { box: [x, y, width, height], strength } of light.lit) {
      // eslint-disable-next-line no-restricted-syntax -- a canvas reads no CSS variable
      context.shadowColor = `rgba(0, 0, 0, ${strength})`;
      context.beginPath();
      context.roundRect((x - ROOM) / SHARE - FAR, (y - ROOM) / SHARE, (width + 2 * ROOM) / SHARE, (height + 2 * ROOM) / SHARE, CORNER / SHARE);
      // Twice, so that the middle is fully clear and only the edge is soft.
      context.fill();
      context.fill();
    }
  };

  return {
    turnTo(light, atOnce = false) {
      stopMoving();
      if (atOnce) return paint(light);
      const from = shown;
      stopMoving = frameTween(LIGHT_MS, (share) => paint(share < 1 ? lightBetween(from, light, glide(share)) : light));
    },
    resize(width, height) {
      canvas.width = width / SHARE;
      canvas.height = height / SHARE;
      paint(shown);
    },
    stop: () => stopMoving(),
  };
}
