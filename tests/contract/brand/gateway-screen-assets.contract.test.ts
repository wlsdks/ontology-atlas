import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  GATEWAY_SCREEN_LOCALES,
  gatewayScreenLocale,
  STORE_PICTURES,
  storePictureSrc,
} from '@/views/download/model/gateway-screens';

import { webpSize } from '../lib/webp-size';

/** Device pixels per CSS pixel of each store picture: `PICTURE_RATIO` in `scripts/download/gateway-capture/store-screens.mjs`. */
const STORE_PICTURE_RATIO = 2.5;

/**
 * A Korean capture that is a copy of the English one must fail: captures of one screen in two
 * languages are never byte-identical. Size is read from the WebP header.
 */

const DIR = join(process.cwd(), 'public', 'gateway');
/** The READMEs' pictures: whole app windows, 1336×860 CSS pixels at scale 2. */
const GATEWAY_SCREEN_FILES = ['harness', 'library', 'projects', 'changes', 'git'] as const;
const GATEWAY_SCREEN_PIXELS = { width: 2672, height: 1720 } as const;

const gatewayScreenSrc = (file: string, locale: string) => `/gateway/${file}.${gatewayScreenLocale(locale)}.webp`;

const read = (file: string, locale: string) =>
  readFileSync(join(process.cwd(), 'public', gatewayScreenSrc(file, locale)));

describe('gateway screen captures — one set per locale', () => {
  it('there are registered screens — it does not pass empty-handed', () => {
    expect(GATEWAY_SCREEN_FILES.length).toBeGreaterThan(0);
    expect(GATEWAY_SCREEN_LOCALES.length).toBeGreaterThan(0);
  });

  for (const file of GATEWAY_SCREEN_FILES) {
    for (const locale of GATEWAY_SCREEN_LOCALES) {
      it(`${file}.${locale}.webp — exists, is over 10KB, and has the capture size`, () => {
        const buffer = read(file, locale);
        expect(buffer.length, `${file}.${locale}.webp is too small`).toBeGreaterThan(10_000);
        expect(webpSize(buffer)).toEqual(GATEWAY_SCREEN_PIXELS);
      });
    }

    it(`${file}: the two locales are not the same file`, () => {
      expect(
        read(file, 'ko').equals(read(file, 'en')),
        `${file}.ko.webp and ${file}.en.webp are the same file — a Korean visitor sees the English screen`,
      ).toBe(false);
    });
  }

  for (const [picture, { width, height }] of Object.entries(STORE_PICTURES)) {
    const pixels = { width: width * STORE_PICTURE_RATIO, height: height * STORE_PICTURE_RATIO };
    it(`the example's ${picture} picture exists in each locale at its CSS size at its ratio, not one file twice`, () => {
      const [first, ...rest] = GATEWAY_SCREEN_LOCALES.map((locale) => {
        const src = storePictureSrc(picture as never, locale);
        const buffer = readFileSync(join(process.cwd(), 'public', src));
        expect(buffer.length, src).toBeGreaterThan(10_000);
        expect(webpSize(buffer), src).toEqual(pixels);
        return buffer;
      });
      for (const other of rest) expect(other.equals(first!)).toBe(false);
    });
  }

  it('no old capture without a locale and no unregistered capture remains', () => {
    const expected = new Set(
      [...GATEWAY_SCREEN_FILES, ...Object.values(STORE_PICTURES).map(({ file }) => file)]
        .flatMap((file) => GATEWAY_SCREEN_LOCALES.map((locale) => `${file}.${locale}.webp`)),
    );
    const strays = readdirSync(DIR).filter((name) => !expected.has(name));
    expect(strays, 'a capture nobody reads only adds to the shipped size').toEqual([]);
  });

  it('a locale without a capture set reads the English captures', () => {
    expect(gatewayScreenSrc('git', 'ja')).toBe('/gateway/git.en.webp');
    expect(gatewayScreenSrc('git', 'ko')).toBe('/gateway/git.ko.webp');
  });
});
