import { between, clamp, mix, smooth } from '../../../../lib/scene/easing';
import { context, offscreen } from '../light';

/** How a flat picture lies on the floor: which of its rows, how long, how soft and how it leans. */
export interface Lie {
  /** Softness as a step of `soften`: 0 is sharp, and it grows with the distance from the letters. */
  blur: number;
  from: number;
  to: number;
  length: number;
  shear: number;
  /** Its width at the letters and at its far end, as a share of the picture's own. */
  near: number;
  far: number;
}

/** Draws a picture row by row as a shadow on the floor: it widens and softens as it comes nearer. */
export function floorShadow({ width, depth, dpr }: { width: number; depth: number; dpr: number }) {
  const canvas = offscreen(Math.round(width * dpr), Math.ceil(depth * dpr) + 2);
  const paint = context(canvas);
  return {
    lay(target: CanvasRenderingContext2D, softer: readonly HTMLCanvasElement[], lie: Lie, strength: number, centre: number, top: number) {
      if (strength < 0.01) return;
      const rows = Math.max(4, Math.round(depth * lie.length * dpr));
      const sharp = softer[0]!.width / dpr;
      const rowOf = (share: number) => mix(lie.from, lie.to, share ** 0.86);
      paint.globalCompositeOperation = 'source-over';
      paint.clearRect(0, 0, canvas.width, canvas.height);
      paint.imageSmoothingQuality = 'high';
      paint.globalCompositeOperation = 'lighter';
      for (let row = 0; row < rows; row += 2) {
        const share = row / rows;
        const blur = clamp(lie.blur + 0.5 * share * share, 0, 3.99);
        const step = Math.floor(blur);
        const [source, sourceEnd] = [rowOf(share), rowOf(between(row + 2, 0, rows))];
        const wide = mix(lie.near, lie.far, share) * sharp * dpr;
        // Two neighbouring softnesses are mixed, so it softens without a step.
        for (const [index, part] of [[step, 1 - (blur - step)], [step + 1, blur - step]] as const) {
          if (part < 0.02) continue;
          const picture = softer[Math.min(index, softer.length - 1)]!;
          const scale = picture.width / sharp;
          paint.globalAlpha = part * (1 - 0.45 * smooth(share));
          paint.drawImage(picture, 0, source * scale, picture.width, Math.max(0.5, (sourceEnd - source) * scale), canvas.width / 2 - wide / 2 + lie.shear * share * dpr, row, wide, 2);
        }
      }
      target.globalAlpha = strength;
      target.drawImage(canvas, centre - canvas.width / dpr / 2, top, canvas.width / dpr, canvas.height / dpr);
    },
  };
}
