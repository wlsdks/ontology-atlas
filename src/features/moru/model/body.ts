/** One sprite pixel is one CSS pixel, so a size is also the side of its cell. */
export type MoruSize = 32 | 64 | 128;

export const MORU_SIZES: readonly MoruSize[] = [32, 64, 128];

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface WindowSize {
  width: number;
  height: number;
}

interface MoruBody {
  width: number;
  height: number;
  /** The feet inside the cell; every place in this slice names the feet. */
  feet: Point;
}

export const MORU_BODY: Readonly<Record<MoruSize, MoruBody>> = {
  32: { width: 24, height: 20, feet: { x: 16, y: 26 } },
  64: { width: 52, height: 32, feet: { x: 32, y: 50 } },
  128: { width: 104, height: 62, feet: { x: 64, y: 100 } },
};

const HIT_SIDE = 4;
const HIT_ABOVE_AND_BELOW = 6;

export function hitBox(feet: Point, size: MoruSize): Box {
  const body = MORU_BODY[size];
  return {
    left: feet.x - body.width / 2 - HIT_SIDE,
    right: feet.x + body.width / 2 + HIT_SIDE,
    top: feet.y - body.height - HIT_ABOVE_AND_BELOW,
    bottom: feet.y + HIT_ABOVE_AND_BELOW,
  };
}
