import { describe, expect, it } from 'vitest';
import { measuredScenes } from './places';
import { poseOf, scoreOf, type Form, type PicturedId } from './scenes';

const PICTURED = ['tickets', 'harness', 'computer', 'constellation'] as const satisfies readonly PicturedId[];
const EVERY = PICTURED.flatMap((scene) => (['wide', 'phone'] as const satisfies readonly Form[]).flatMap((form) => ['ko', 'en'].map((locale) => ({ scene, form, locale }))));

describe('the pictures of the five parts', () => {
  it.each(EVERY)('$scene, $form, $locale: every piece lies inside its picture', ({ scene, form, locale }) => {
    const { size, pieces } = measuredScenes(locale)[scene][form];
    for (const [x, y, width, height] of Object.values(pieces)) {
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(size[0]);
      expect(y + height).toBeLessThanOrEqual(size[1]);
    }
  });

  it.each(EVERY)('$scene, $form, $locale: every piece that was measured comes in, and the score fills its time', ({ scene, form, locale }) => {
    const measured = measuredScenes(locale)[scene][form];
    const score = scoreOf(scene, measured);
    expect(score.map(({ piece }) => piece).sort()).toEqual(Object.keys(measured.pieces).sort());
    expect(Math.min(...score.map(({ from }) => from))).toBe(0);
    expect(Math.max(...score.map(({ to }) => to))).toBe(1);
  });

  it('leaves a piece whole once it has come', () => {
    for (const way of ['right', 'left', 'down', 'iris', 'rise'] as const) expect(poseOf({ piece: 'a', from: 0, to: 0.5, way }, 0.5)).toEqual({ clipPath: 'none', opacity: 1, transform: 'none' });
  });
});
