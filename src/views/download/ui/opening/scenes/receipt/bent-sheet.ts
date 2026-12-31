import { clamp, mix, smooth } from '../../../../lib/scene/easing';
import { context, offscreen, ramp, type LightStop } from '../light';
import type { SlipPoint } from './bend';
import type { Slip } from './slip-lines';
import { litSlip, printedSlip } from './slip-picture';

const SHADE_STEPS = 48;
/** A shift of less than this many pixels is not seen. */
const UNSEEN = 0.3;
/** While the light eats outwards each row has its own strength, so only so many are drawn as one. */
const BURNING_BAND = 4;

interface SheetLight {
  /** How bright the room's lamp is. */
  lamp: number;
  /** How far the light has come through the paper, and how strong it is. */
  spread: number;
  burn: number;
}

/**
 * Draws the flat slip bent along its middle line, in bands as low as one row of the screen, on a
 * sheet of its own; the shade and the light are then laid over the whole sheet. Everything it draws on is kept.
 */
export function bentSheet({ slip, face, scale, dpr }: { slip: Slip; face: string; scale: number; dpr: number }) {
  const density = Math.ceil(dpr * Math.max(1, scale) * 1.25);
  const printed = printedSlip(slip, face, density);
  const lit = litSlip(slip, face, density);
  const width = Math.ceil(slip.width * scale * 1.12 * dpr) + 60;
  const height = Math.ceil(slip.length * scale * dpr) + 8;
  const sheet = offscreen(width, height);
  const glow = offscreen(width, height);
  const paper = context(sheet);
  const light = context(glow);
  // What each row of the screen shows: which part of the slip, its left edge, its width and its tilt.
  const place = new Float64Array(height);
  const left = new Float64Array(height);
  const wide = new Float64Array(height);
  const tilt = new Float64Array(height);

  function readRows(points: readonly SlipPoint[], middle: number, firstRow: number, rows: number) {
    let near = points.length - 1;
    for (let row = 0; row < rows; row += 1) {
      const y = (row + firstRow) / dpr;
      while (near > 0 && points[near - 1]!.y <= y) near -= 1;
      const above = points[near]!;
      const below = points[Math.max(0, near - 1)]!;
      const share = clamp((y - above.y) / Math.max(0.001, below.y - above.y));
      const across = mix(above.width, below.width, share);
      place[row] = mix(above.place, below.place, share);
      left[row] = (mix(above.x, below.x, share) - middle - across / 2) * dpr + width / 2;
      wide[row] = across * dpr;
      tilt[row] = mix(above.tilt, below.tilt, share);
    }
  }

  const burns = (row: number) => place[row]! >= slip.burnTop - 1 && place[row]! <= slip.burnFoot + 1;

  /** The upright part of the slip hardly bends, so rows that one picture shows as well are drawn as one, up to where the light ends. */
  function bandEnd(row: number, rows: number, longest: number, pace: number): number {
    const isAlike = (next: number) =>
      burns(next) === burns(row) &&
      Math.abs(wide[next]! - wide[row]!) < UNSEEN && Math.abs(left[next]! - left[row]!) < UNSEEN && Math.abs(place[next]! - place[row]! - pace * (next - row)) * density < UNSEEN;
    let next = row + 1;
    while (next < rows && next - row < longest && isAlike(next)) next += 1;
    return next;
  }

  function drawRows(rows: number, { spread, burn }: SheetLight) {
    const { burnTop, burnFoot } = slip;
    for (let row = 0, next = 0; row < rows; row = next) {
      const from = place[row]!;
      const pace = row + 1 < rows ? place[row + 1]! - from : 0;
      next = bandEnd(row, rows, burn > 0 && spread < 1 ? BURNING_BAND : rows, pace);
      const high = Math.max(1, (next < rows ? place[next]! - from : pace * (next - row)) * density);
      paper.drawImage(printed, 0, Math.min(printed.height - high, from * density), printed.width, high, left[row]! - 1.5, row, wide[row]! + 3, next - row);
      if (burn === 0 || !burns(row)) continue;
      // It burns through at the line's own words first and eats outwards.
      const share = (from - burnTop) / (burnFoot - burnTop);
      light.globalAlpha = smooth(clamp(spread * 2.1 - Math.abs(share - 0.38) * 1.5));
      light.drawImage(lit, 0, clamp(from * density, burnTop * density, burnFoot * density - high), lit.width, high, left[row]!, row, wide[row]!, next - row);
    }
  }

  /** The rows were drawn a little too wide: one smooth outline cuts them. */
  function trim(rows: number) {
    paper.globalCompositeOperation = 'destination-in';
    paper.fillStyle = '#000';
    paper.beginPath();
    for (let row = 0; row <= rows; row += 4) paper.lineTo(left[Math.min(rows - 1, row)]!, row);
    for (let row = rows; row >= 0; row -= 4) {
      const at = Math.min(rows - 1, row);
      paper.lineTo(left[at]! + wide[at]!, row);
    }
    paper.fill();
  }

  function shade(rows: number, { lamp, burn }: SheetLight) {
    const dark: LightStop[] = [];
    const warm: LightStop[] = [];
    for (let step = 0; step <= SHADE_STEPS; step += 1) {
      const share = step / SHADE_STEPS;
      const row = Math.min(rows - 1, Math.round(share * (rows - 1)));
      const fromBurn = Math.max(slip.burnTop - place[row]!, place[row]! - slip.burnFoot, 0);
      const fromSlot = ((1 - share) * rows) / dpr;
      const fallen = clamp((tilt[row]! * 57.3 - 4) / 58) * 0.6;
      const inSlot = 0.4 * clamp(1 - fromSlot / 64) ** 2;
      dark.push([share, 26, 15, 5, clamp(1 - (1 - fallen) * (1 - inSlot) * (1 - (1 - lamp) * 0.56))]);
      warm.push([share, 255, 176, 74, burn * (0.4 * Math.exp(-fromBurn / 16) + 0.16 * Math.exp(-fromBurn / 80))]);
    }
    paper.globalCompositeOperation = 'source-atop';
    for (const stops of burn > 0 ? [dark, warm] : [dark]) {
      paper.fillStyle = ramp(paper.createLinearGradient(0, 0, 0, rows), 1, stops);
      paper.fillRect(0, 0, width, rows);
    }
  }

  return {
    draw(target: CanvasRenderingContext2D, points: readonly SlipPoint[], slot: { x: number; y: number }, how: SheetLight) {
      const firstRow = Math.floor(points.at(-1)!.y * dpr);
      const rows = Math.min(height, Math.ceil(slot.y * dpr) - firstRow);
      for (const side of [paper, light]) {
        side.globalCompositeOperation = 'source-over';
        side.globalAlpha = 1;
        side.imageSmoothingQuality = 'high';
        side.clearRect(0, 0, width, height);
      }
      readRows(points, slot.x, firstRow, rows);
      drawRows(rows, how);
      trim(rows);
      shade(rows, how);
      for (const layer of how.burn > 0 ? [sheet, glow] : [sheet]) {
        target.drawImage(layer, 0, 0, width, rows, slot.x - width / 2 / dpr, firstRow / dpr, width / dpr, rows / dpr);
      }
    },
  };
}
