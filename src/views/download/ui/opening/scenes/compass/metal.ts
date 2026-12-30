import { mixColor, ramp, type LightStop } from '../light';
import { BREAK, centred, cutBreaks, INNER, ringPath, TO_BREAK, TURN } from './dial';

type Tone = readonly [red: number, green: number, blue: number, alpha: number];

interface Metal {
  face: readonly (readonly [at: number, color: string])[];
  /** Its edges toward the lamp, and away from it. */
  bright: Tone;
  dim: Tone;
  /** How strongly it was polished. */
  polish: number;
}

/** The ring before the needle has passed, and after. */
export const DARK_METAL: Metal = {
  face: [
    [0, '#4a4943'],
    [0.45, '#2b2a27'],
    [1, '#191917'],
  ],
  bright: [255, 255, 255, 0.34],
  dim: [0, 0, 0, 0.55],
  polish: 0.7,
};
export const LIT_METAL: Metal = {
  face: [
    [0, '#fff7e6'],
    [0.5, '#f3e4c8'],
    [1, '#b9a47d'],
  ],
  bright: [255, 255, 255, 0.95],
  dim: [96, 76, 40, 0.55],
  polish: 2,
};

const SHEEN: readonly LightStop[] = [
  [0, 255, 255, 255, 0],
  [0.08, 255, 255, 255, 0.05],
  [0.16, 255, 255, 255, 0],
  [0.3, 255, 255, 255, 0.1],
  [0.42, 255, 255, 255, 0],
  [0.58, 255, 255, 255, 0.03],
  [0.63, 255, 255, 255, 0.22],
  [0.7, 255, 255, 255, 0.03],
  [0.86, 255, 255, 255, 0.1],
  [1, 255, 255, 255, 0],
];
const GROUND_SHADOW = [
  [0, 0, 0, 0, 0.8],
  [1, 0, 0, 0, 0],
] as const;
const RIM_SHADOW = [
  [0, 0, 0, 0, 0],
  [1, 0, 0, 0, 0.66],
] as const;

/** The dial under the glass, with the shadow the whole compass lies on. */
export function drawPlate(radius: number, dpr: number): HTMLCanvasElement {
  const { canvas, paint } = centred(radius * 3, dpr);
  const disc = (y: number, size: number, fill: CanvasGradient) => {
    paint.fillStyle = fill;
    paint.beginPath();
    paint.arc(0, y, size, 0, TURN);
    paint.fill();
  };
  disc(radius * 0.1, radius * 1.45, ramp(paint.createRadialGradient(0, radius * 0.1, radius * 0.9, 0, radius * 0.16, radius * 1.45), 1, GROUND_SHADOW));
  const enamel = paint.createRadialGradient(-radius * 0.25, -radius * 0.35, 0, 0, 0, radius);
  enamel.addColorStop(0, '#1d1f2d');
  enamel.addColorStop(0.55, '#12131a');
  enamel.addColorStop(1, '#0a0b0f');
  disc(0, radius * (INNER + 0.02), enamel);
  disc(0, radius * (INNER + 0.02), ramp(paint.createRadialGradient(0, radius * 0.07, radius * 0.68, 0, radius * 0.05, radius * 0.9), 1, RIM_SHADOW));
  return canvas;
}

export function drawRing({ face, bright, dim, polish }: Metal, radius: number, dpr: number): HTMLCanvasElement {
  const { canvas, paint } = centred(radius * 2.2, dpr);
  const metal = paint.createLinearGradient(-radius * 0.7, -radius * 0.75, radius * 0.7, radius * 0.8);
  for (const [at, color] of face) metal.addColorStop(at, color);
  ringPath(paint, radius);
  paint.fillStyle = metal;
  paint.fill();
  turnOnLathe(paint, radius, polish);
  ringPath(paint, radius);
  paint.fillStyle = ramp(paint.createConicGradient(0, 0, 0), polish, SHEEN);
  paint.fill();

  const edge = (size: number, from: Tone, to: Tone, width: number) => {
    paint.strokeStyle = ramp(paint.createLinearGradient(-radius * 0.6, -radius * 0.8, radius * 0.6, radius * 0.8), 1, [
      [0, ...from],
      [1, ...to],
    ]);
    paint.lineWidth = width;
    paint.beginPath();
    paint.arc(0, 0, size, 0, TURN);
    paint.stroke();
  };
  edge(radius - 0.75, bright, dim, 1.5);
  edge(radius * INNER + 0.75, dim, bright, 1.5);
  edge(radius - 3.4, dim, bright, 0.8);

  cutBreaks(paint, radius);
  paint.rotate(TO_BREAK);
  paint.lineWidth = 1.4;
  for (const end of [1, -1]) {
    for (const side of [1, -1]) {
      const [red, green, blue, alpha] = side * end > 0 ? bright : dim;
      const y = side * ((BREAK * radius) / 2 + 0.7);
      paint.strokeStyle = mixColor([red, green, blue], [red, green, blue], 1);
      paint.globalAlpha = alpha;
      paint.beginPath();
      paint.moveTo(end * radius * (INNER + 0.004), y);
      paint.lineTo(end * radius * 0.992, y);
      paint.stroke();
    }
  }
  return canvas;
}

/** Hair lines round the ring, none quite like the next. */
function turnOnLathe(paint: CanvasRenderingContext2D, radius: number, polish: number) {
  paint.save();
  ringPath(paint, radius);
  paint.clip();
  paint.lineWidth = 0.5;
  for (let line = 0; radius * INNER + line / 2 < radius; line += 1) {
    const pale = ((line * 7919) % 13) / 13 > 0.5;
    paint.strokeStyle = pale ? '#fff' : '#000';
    paint.globalAlpha = pale ? 0.05 * polish * (((line * 31) % 7) / 7) : 0.09 * (((line * 17) % 5) / 5);
    paint.beginPath();
    paint.arc(0, 0, radius * INNER + line / 2, 0, TURN);
    paint.stroke();
  }
  paint.restore();
}
