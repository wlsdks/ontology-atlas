import { context, offscreen, type StageBox } from '../../../opening/scenes/light';

/**
 * How many device pixels the map may paint. A computer that draws without a graphics chip gets fewer
 * while the map moves, and every one of them back once it stands still.
 */

const ALL = 4_200_000;
const SIDE = 256;
const WHITE = '255,255,255';
const FILLS = 16;
/** A frame this late, twice in a row, is one the canvas was too large for. */
const LATE_MS = 26;
const PAUSED_MS = 400;

/** Times a few soft fills, which is what most of a frame of the map is. */
function pixelsHere(): number {
  const canvas = offscreen(SIDE, SIDE);
  const paint = context(canvas);
  const began = performance.now();
  const light = paint.createRadialGradient(SIDE / 2, SIDE / 2, 0, SIDE / 2, SIDE / 2, SIDE / 2);
  light.addColorStop(0, `rgba(${WHITE},.2)`);
  light.addColorStop(1, `rgba(${WHITE},0)`);
  paint.fillStyle = light;
  paint.globalCompositeOperation = 'lighter';
  for (let fill = 0; fill < FILLS; fill += 1) paint.fillRect(0, 0, SIDE, SIDE);
  // Reading one pixel waits for the fills.
  paint.getImageData(0, 0, 1, 1);
  const took = performance.now() - began;
  return took < 1.5 ? ALL : took < 4 ? 2_000_000 : 1_000_000;
}

export function pixelBudget() {
  const most = pixelsHere();
  let lean = 1;
  let late = 0;
  let last = 0;
  return {
    /** Says a frame of the play is being drawn, `step` ms of the scene after the one before. */
    played(step: number) {
      const now = performance.now();
      const gap = now - last;
      last = now;
      if (step <= 0 || step > 60 || gap <= LATE_MS || gap >= PAUSED_MS) {
        late = 0;
      } else if (++late >= 2 && lean > 0.2) {
        lean *= 0.55;
        late = 0;
      }
    },
    /** Fits a canvas to its stage; `sharp` gives a still picture every pixel it can have. */
    fit(canvas: HTMLCanvasElement, stage: HTMLElement, last: StageBox, sharp: boolean): StageBox {
      const { clientWidth: width, clientHeight: height } = stage;
      const dpr = Math.max(0.5, Math.min(2, window.devicePixelRatio || 1, Math.sqrt((sharp ? ALL : most * lean) / Math.max(1, width * height))));
      if (last.width === width && last.height === height && last.dpr === dpr) return last;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      return { width, height, dpr };
    },
  };
}
