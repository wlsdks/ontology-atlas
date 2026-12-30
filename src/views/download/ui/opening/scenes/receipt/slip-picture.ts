import { context, offscreen } from '../light';
import { ADDED, REMOVED, type Slip } from './slip-lines';

const INK = '#1b1a16';
const LIT_INK = '#1a0f03';

const PAPER = [
  [0, '#dcd8cd'],
  [0.06, '#f1eee6'],
  [0.5, '#ece8df'],
  [0.94, '#dfdbd0'],
  [1, '#c4c0b4'],
] as const;
const LIT_PAPER = [
  [0, '#ffe3a4'],
  [0.35, '#ffce6c'],
  [0.75, '#f7ae37'],
  [1, '#e08f22'],
] as const;

/** The whole slip as it lies flat, printed in the font families `face`, `density` pixels to one of its units. */
export function printedSlip(slip: Slip, face: string, density: number): HTMLCanvasElement {
  const { canvas, paint } = blank(slip, density);
  const paper = paint.createLinearGradient(0, 0, slip.width, 0);
  for (const [at, color] of PAPER) paper.addColorStop(at, color);
  paint.fillStyle = paper;
  paint.fillRect(0, 0, slip.width, slip.length);
  layFibres(paint, slip);
  print(paint, slip, face, INK, false);
  // A printing head never lays the ink down quite evenly.
  paint.fillStyle = '#ece8df';
  for (let row = 0; row < slip.length; row += 2) {
    paint.globalAlpha = 0.05 + (0.07 * ((row * 37) % 11)) / 11;
    paint.fillRect(0, row, slip.width, 0.7);
  }
  return canvas;
}

/** Only what was left out, with light coming through the paper. */
export function litSlip(slip: Slip, face: string, density: number): HTMLCanvasElement {
  const { canvas, paint } = blank(slip, density);
  const middle = (slip.burnTop + slip.burnFoot) / 2;
  const light = paint.createRadialGradient(slip.width / 2, middle, 0, slip.width / 2, middle, slip.width * 0.62);
  for (const [at, color] of LIT_PAPER) light.addColorStop(at, color);
  paint.fillStyle = light;
  paint.beginPath();
  paint.roundRect(14, slip.burnTop, slip.width - 28, slip.burnFoot - slip.burnTop, 3);
  paint.fill();
  print(paint, slip, face, LIT_INK, true);
  return canvas;
}

function blank(slip: Slip, density: number) {
  const canvas = offscreen(slip.width * density, slip.length * density);
  const paint = context(canvas);
  paint.scale(density, density);
  return { canvas, paint };
}

function layFibres(paint: CanvasRenderingContext2D, { width, length }: Slip) {
  // A fixed seed: the paper is the same on every visit and in every capture.
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let fibre = 0; fibre < 5200; fibre += 1) {
    const pale = random() > 0.5;
    paint.fillStyle = pale ? '#fff' : '#60543c';
    paint.globalAlpha = pale ? 0.1 : 0.045;
    const long = 1 + random() * 3;
    const lies = random() > 0.5;
    paint.fillRect(random() * width, random() * length, lies ? long : 0.5, lies ? 0.5 : long);
  }
  paint.globalAlpha = 1;
}

function print(paint: CanvasRenderingContext2D, slip: Slip, face: string, ink: string, onlyBurning: boolean) {
  const margin = slip.width * 0.077;
  const right = slip.width - margin;
  paint.textBaseline = 'middle';
  for (const line of slip.lines) {
    if (onlyBurning && !line.burns) continue;
    const middle = line.top + line.height / 2;
    paint.font = `${line.bold ? 700 : 400} ${line.size}px ${face}`;
    paint.fillStyle = ink;
    // A line too long for the slip, as some languages have, is set narrower.
    const room = right - margin - (line.right ? 64 : 0);
    const wide = paint.measureText(line.left).width;
    paint.save();
    paint.translate(margin, middle + 0.5);
    paint.scale(wide > room ? room / wide : 1, 1);
    paint.fillText(line.left, 0, 0);
    paint.restore();
    paint.textAlign = 'right';
    if (line.right.startsWith(ADDED)) {
      paint.fillStyle = '#8c2626';
      paint.fillText(REMOVED, right, middle + 0.5);
      paint.fillStyle = '#1f5a2e';
      paint.fillText(ADDED, right - 28, middle + 0.5);
    } else {
      paint.fillText(line.right, right, middle + 0.5);
    }
    paint.textAlign = 'left';
    if (line.rule) dash(paint, margin, right, middle);
  }
}

function dash(paint: CanvasRenderingContext2D, from: number, to: number, y: number) {
  paint.strokeStyle = '#8f8b7e';
  paint.lineWidth = 1.2;
  paint.setLineDash([3, 3]);
  paint.beginPath();
  paint.moveTo(from, y);
  paint.lineTo(to, y);
  paint.stroke();
  paint.setLineDash([]);
}
