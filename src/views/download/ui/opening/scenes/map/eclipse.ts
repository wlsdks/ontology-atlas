import { between, clamp, easeInOut, mix, smooth } from '../../../../lib/scene/easing';
import { context, offscreen } from '../light';
import type { Point } from './camera';
import { circle, drawGlow, type Glows } from './glow';
import { ECLIPSE, type Lights } from './timing';

/** The disc's radius in map units. */
const DISC = 43;
export const discRadius = (at: Point): number => DISC * at.k;

const CORONA_PX = 640;
/** The corona reaches this many times the disc's radius. */
const CORONA_REACH = 5;
/** Where on the rim the first bead of light breaks out. */
const BEAD_ANGLE = 2.5;
const RIM = [
  { width: 0.15, ink: '#f0a030', strength: 0.55 },
  { width: 0.075, ink: '#ffd27a', strength: 0.9 },
  { width: 0.034, ink: '#fff8e4', strength: 1 },
] as const;

/**
 * The light around the disc: a hard rim, a soft body and uneven streamers. Every pixel is worked
 * out, so it is made once, before the scene plays.
 */
export function makeCorona(): HTMLCanvasElement {
  const canvas = offscreen(CORONA_PX, CORONA_PX);
  const paint = context(canvas);
  const image = paint.createImageData(CORONA_PX, CORONA_PX);
  const middle = CORONA_PX / 2;
  const disc = middle / CORONA_REACH;
  for (let y = 0; y < CORONA_PX; y += 1) {
    for (let x = 0; x < CORONA_PX; x += 1) {
      const radius = Math.hypot(x - middle, y - middle) / disc;
      if (radius < 0.94 || radius > 4.98) continue;
      const angle = Math.atan2(y - middle, x - middle);
      const streamer = 0.62 + 0.2 * Math.sin(angle * 3 + 1.1) + 0.13 * Math.sin(angle * 7 - 0.6) + 0.07 * Math.sin(angle * 17 + 2);
      const outside = Math.max(0, radius - 1);
      const rim = Math.exp(-outside / 0.045);
      const body = Math.exp(-outside / 0.26) * (0.55 + 0.45 * streamer);
      const far = Math.exp(-outside / 1.05) * streamer * 0.42;
      const cut = clamp((radius - 0.95) / 0.05) * smooth(clamp((CORONA_REACH - radius) / 2.6));
      const red = rim * 255 + body * 250 + far * 214;
      const green = rim * 240 + body * 176 + far * 118;
      const blue = rim * 200 + body * 62 + far * 26;
      const brightest = Math.max(red, green, blue, 1);
      const at = (y * CORONA_PX + x) * 4;
      image.data[at] = (red / brightest) * 255;
      image.data[at + 1] = (green / brightest) * 255;
      image.data[at + 2] = (blue / brightest) * 255;
      // A little unevenness breaks the rings an 8-bit screen would show.
      image.data[at + 3] = Math.min(1, (rim + body * 0.92 + far) * cut) * 255 + (((x * 7 + y * 13) % 5) - 2) * 0.3;
    }
  }
  paint.putImageData(image, 0, 0);
  return canvas;
}

/** A bead of light first, then the rim runs both ways round, then the light it throws. */
export function drawEclipse(paint: CanvasRenderingContext2D, glows: Glows, corona: HTMLCanvasElement, at: Point, { t, rim, sun }: Lights) {
  if (rim <= 0) return;
  const radius = discRadius(at);
  const reach = radius * CORONA_REACH;
  const half = Math.PI * easeInOut(rim);
  paint.globalCompositeOperation = 'lighter';
  paint.globalAlpha = sun;
  paint.drawImage(corona, at.x - reach, at.y - reach, reach * 2, reach * 2);
  paint.globalCompositeOperation = 'source-over';
  paint.globalAlpha = clamp(rim * 4);
  paint.fillStyle = '#060507';
  circle(paint, at.x, at.y, radius * 0.985);
  paint.fill();

  paint.globalCompositeOperation = 'lighter';
  paint.lineCap = 'round';
  for (const { width, ink, strength } of RIM) {
    paint.globalAlpha = strength * mix(1, 0.8, sun);
    paint.strokeStyle = ink;
    paint.lineWidth = radius * width;
    paint.beginPath();
    paint.arc(at.x, at.y, radius, BEAD_ANGLE - half, BEAD_ANGLE + half);
    paint.stroke();
  }
  const bead = Math.sin(Math.PI * between(t, ECLIPSE - 0.02, ECLIPSE + 0.62));
  if (bead > 0) {
    const [x, y] = [at.x + Math.cos(BEAD_ANGLE) * radius, at.y + Math.sin(BEAD_ANGLE) * radius];
    drawGlow(paint, glows.ember, x, y, radius * 3.4 * bead, bead);
    drawGlow(paint, glows.white, x, y, radius * 0.9 * bead, bead);
  }
  paint.globalCompositeOperation = 'source-over';
}
