import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { loadPlaces, pictureLocale } from '../../lib/play/places';
import { pictureOf } from '../../lib/play/pictures';
import { TASK, TERMINAL, WRITES } from './task-pictures';

const inPublic = (file: string) => join(process.cwd(), 'public', file);

/** The terminal of a picture in the picture's own pixels, `scale` of them to one of the page. */
async function terminalOf(name: string, locale: string, form: 'wide' | 'phone') {
  const places = (await loadPlaces(locale))[form];
  const { file, over } = pictureOf(`${form}-${name}`, places, locale);
  const { width: across } = await sharp(inPublic(file)).metadata();
  const scale = across / places.size[0];
  const laid = over ? [{ input: inPublic(over.file), left: Math.round(over.box[0] * scale), top: Math.round(over.box[1] * scale) }] : [];
  const whole = await sharp(inPublic(file)).composite(laid).png().toBuffer();
  const [left, top, width, height] = TERMINAL[form].box.map((side) => side * scale) as [number, number, number, number];
  return { scale, width, grey: await sharp(whole).extract({ left, top, width, height }).flatten().greyscale().raw().toBuffer() };
}

describe('the pictures the window writes over one another', () => {
  // A later capture may move a line, and the page would then print half of one.
  it.each((['ko', 'en'] as const).flatMap((locale) => (['wide', 'phone'] as const).map((form) => ({ locale, form }))))('hold the same lines above the first new one: $locale $form', async ({ locale, form }) => {
    const { box, line } = TERMINAL[form];
    for (const [index, { from, scrolls }] of WRITES[pictureLocale(locale)][form].entries()) {
      const [before, after] = await Promise.all([terminalOf(TASK[index]!, locale, form), terminalOf(TASK[index + 1]!, locale, form)]);
      const climb = scrolls * line * before.scale;
      const kept = ((from - box[1]) * before.scale - climb) * before.width;
      const old = before.grey.subarray(climb * before.width, climb * before.width + kept);
      let changed = 0;
      for (let at = 0; at < kept; at += 1) if (Math.abs(old[at]! - after.grey[at]!) > 60) changed += 1;
      // A dot turns green as its step ends.
      expect(changed / kept, `${TASK[index]} to ${TASK[index + 1]}`).toBeLessThan(0.002);
    }
  });
});
