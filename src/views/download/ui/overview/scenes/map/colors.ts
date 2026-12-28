import { sprite, type LightStop } from '../../../opening/scenes/light';

/** The map's colours, as the canvas takes them: the app's lilac for a selection, copper for a use. */
export const LILAC = '154,162,255';
export const COPPER = '226,160,122';
export const GROUND = '#0a0a0d';

/** A light that is brightest in its middle and gone at its edge. */
export const fadingOut = (red: number, green: number, blue: number): readonly LightStop[] => [
  [0, red, green, blue, 0.5],
  [0.12, red, green, blue, 0.3],
  [0.3, red, green, blue, 0.13],
  [0.6, red, green, blue, 0.035],
  [1, red, green, blue, 0],
];

export const makeGlows = () => ({
  lilac: sprite(fadingOut(154, 162, 255)),
  copper: sprite(fadingOut(226, 160, 122)),
  grey: sprite(fadingOut(170, 176, 196)),
});
export type Glows = ReturnType<typeof makeGlows>;
