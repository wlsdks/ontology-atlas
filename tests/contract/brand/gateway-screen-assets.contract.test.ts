import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CHAPTERS, ENDS_ON, PHONE_SLOTS, PHONE_WIDTH, STAGE } from '@/views/download/lib/play/chapters';
import { CARRIED, MOMENTS, type Places } from '@/views/download/lib/play/moments';
import type { Measured } from '@/views/download/lib/play/places';
import type { Form, MeasuredScenes, PicturedId } from '@/views/download/lib/core/scenes';
import { PANEL } from '@/views/download/lib/core/menu-bar';
import { PARTS } from '@/views/download/lib/phone/part-names';
import { pictureOfPart } from '@/views/download/lib/phone/part-pictures';
import { PHONE_PICTURES, screenOf } from '@/views/download/lib/phone/screens';
import { webpSize } from '../lib/webp-size';

/**
 * The screens the website serves as pictures: the Git screen for the READMEs and its structured data, and
 * the Overview's and the download page's. A Korean capture that is a copy of the English one must fail: two languages are never
 * byte-identical.
 */
const DIR = join(process.cwd(), 'public', 'gateway');
const OVERVIEW = join(DIR, 'overview');
const CORE = join(DIR, 'core');
const PLACES = join(process.cwd(), 'src', 'views', 'download', 'lib', 'play');

describe('gateway screen captures: one per locale', () => {
  it('holds the Git screen in English and Korean, whole, and nothing no page or README reads', () => {
    expect(readdirSync(DIR).sort()).toEqual(['core', 'git.en.webp', 'git.ko.webp', 'overview', 'phone']);
    const [english, korean] = ['en', 'ko'].map((locale) => readFileSync(join(DIR, `git.${locale}.webp`)));
    // A whole app window, 1336x860 CSS pixels at scale 2.
    for (const picture of [english!, korean!]) expect(webpSize(picture)).toEqual({ width: 2672, height: 1720 });
    expect(korean!.equals(english!), 'a Korean reader sees the English screen').toBe(false);
  });

  it('holds every picture the website asks for, in both languages at the size it was measured at, and no other', () => {
    const wanted = new Set<string>();
    const sizes = new Map<string, readonly [number, number]>();
    for (const locale of ['en', 'ko'] as const) {
      const { chapters, ...forms } = JSON.parse(readFileSync(join(PLACES, `places.${locale}.json`), 'utf8')) as Measured;
      const differs = Object.assign({}, ...Object.values(forms).map((form) => form.differs)) as Places['differs'];
      const want = (name: string, size: readonly [number, number]) => {
        const difference = differs[name];
        if (difference) expect(differs[difference.from], `${name} lies over ${difference.from}, which is not whole itself`).toBeUndefined();
        if (difference && !difference.box) return;
        wanted.add(`${name}.${locale}.webp`);
        sizes.set(`${name}.${locale}.webp`, difference?.box ? [difference.box[2], difference.box[3]] : size);
      };
      for (const [form, { size }] of Object.entries(forms)) for (const moment of [...MOMENTS, ...CARRIED]) want(`${form}-${moment}`, size);
      for (const chapter of CHAPTERS) {
        expect(chapters[chapter]).toHaveLength(3);
        for (const { picture, part, phone } of chapters[chapter]) {
          for (const name of [picture, ...(part ? [part.picture] : [])]) want(name, STAGE);
          want(phone.picture, [PHONE_WIDTH, PHONE_SLOTS[chapter]]);
        }
        expect(chapters[chapter][2]!.phone.picture, 'what stands there without the page’s code').toBe(ENDS_ON[chapter]);
      }
      want('plate', forms.wide.carry.plate);
      want('report', forms.phone.alone!.report!);
      // The download page shows this one by itself.
      expect(differs['wide-report'], 'the still window is kept whole').toBeUndefined();
    }
    expect(readdirSync(OVERVIEW).sort()).toEqual([...wanted].sort());

    for (const [file, [width, height]] of sizes) {
      const scale = /^(?:phone|part|report)/.test(file) ? 3 : 2;
      const picture = webpSize(readFileSync(join(OVERVIEW, file)));
      expect(Math.max(Math.abs(picture.width - scale * width), Math.abs(picture.height - scale * height)), `${file}: ${picture.width}x${picture.height}`).toBeLessThanOrEqual(2);
    }
    const copies = [...wanted].filter((file) => file.endsWith('.ko.webp') && wanted.has(file.replace('.ko.', '.en.')) && readFileSync(join(OVERVIEW, file)).equals(readFileSync(join(OVERVIEW, file.replace('.ko.', '.en.')))));
    expect(copies, 'a Korean reader sees the English screen').toEqual([]);
  });

  it('holds the download page’s five parts, whole and without what comes in, in both languages at their measured size', () => {
    const scaleOf: Record<Form, number> = { wide: 2, phone: 3 };
    const sizes = new Map<string, readonly [number, number]>();
    for (const locale of ['en', 'ko']) {
      const measured = JSON.parse(readFileSync(join(PLACES, '..', 'core', `places.${locale}.json`), 'utf8')) as MeasuredScenes;
      for (const scene of Object.keys(measured) as PicturedId[]) {
        for (const form of ['wide', 'phone'] as const) {
          const [width, height] = measured[scene][form].size;
          for (const moment of ['before', 'done']) sizes.set(`${scene}-${form}-${moment}.${locale}.webp`, [width * scaleOf[form], height * scaleOf[form]]);
        }
      }
      for (const moment of ['asks', 'allowed']) sizes.set(`panel-${moment}.${locale}.webp`, [PANEL.size[0] * 2, PANEL.size[1] * 2]);
    }
    expect(readdirSync(CORE).sort()).toEqual([...sizes.keys(), 'mark-needs-you.png', 'mark-working.png'].sort());
    for (const [file, [width, height]] of sizes) {
      const picture = webpSize(readFileSync(join(CORE, file)));
      expect(Math.max(Math.abs(picture.width - width), Math.abs(picture.height - height)), `${file}: ${picture.width}x${picture.height}`).toBeLessThanOrEqual(2);
      if (file.endsWith('.ko.webp')) expect(readFileSync(join(CORE, file)).equals(readFileSync(join(CORE, file.replace('.ko.', '.en.')))), `${file} is the English picture`).toBe(false);
    }
  });

  it('holds the phone’s screens of the app at their measured size, and each part of its page has the size it says', () => {
    const near = (file: string, [width, height]: readonly [number, number], scale: number) => {
      const picture = webpSize(readFileSync(join(process.cwd(), 'public', file)));
      expect(Math.max(Math.abs(picture.width - scale * width), Math.abs(picture.height - scale * height)), `${file}: ${picture.width}x${picture.height}`).toBeLessThanOrEqual(2);
    };
    const files: string[] = [];
    for (const locale of ['en', 'ko']) {
      for (const name of PHONE_PICTURES) {
        const { file, size, presses } = screenOf(name, locale);
        files.push(file.split('/').at(-1)!);
        near(file, size, 3);
        for (const [x, y, width, height] of Object.values(presses)) expect(x >= 0 && y >= 0 && x + width <= size[0] && y + height <= size[1], `${name} ${locale}`).toBe(true);
      }
      for (const part of PARTS) {
        if (part === 'git') continue;
        const { file, width, height } = pictureOfPart(part, locale);
        near(file, [width, height], part === 'menuBar' ? 2 : 3);
      }
    }
    expect(readdirSync(join(DIR, 'phone')).sort()).toEqual(files.sort());
    for (const file of files.filter((each) => each.endsWith('.ko.webp'))) expect(readFileSync(join(DIR, 'phone', file)).equals(readFileSync(join(DIR, 'phone', file.replace('.ko.', '.en.')))), `${file} is the English picture`).toBe(false);
  });
});
