/** How a project's picture stands in its square: over all of it, or as a figure on a ground that shows it. */
export type PictureGround = 'fills' | 'dark' | 'light';

const SOLID = 128;
/** Rounded corners leave about a fifth of a square open, a circle too. */
const MOST_OPEN = 0.24;
/** Of 255: under it a figure is lost on the dark ground of the list. */
const DARKEST = 96;

/** Of a square's pixels, red, green, blue and alpha in turn. O(pixels). */
export function groundOf(pixels: ArrayLike<number>): PictureGround {
  const count = pixels.length / 4;
  let solid = 0;
  let light = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at + 3]! < SOLID) continue;
    solid += 1;
    light += 0.299 * pixels[at]! + 0.587 * pixels[at + 1]! + 0.114 * pixels[at + 2]!;
  }
  if (count - solid <= count * MOST_OPEN) return 'fills';
  return light < solid * DARKEST ? 'light' : 'dark';
}
