import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  DOOR_PICTURE_PIXELS,
  DOOR_PICTURES,
  doorBeforeSrc,
  doorPictureSrc,
  GATEWAY_SCREEN_FILES,
  GATEWAY_SCREEN_LOCALES,
  GATEWAY_SCREEN_PIXELS,
  gatewayScreenSrc,
} from '@/views/download/model/gateway-screens';
import { STILL_LOCALES, STILL_NAMES, stillSrc } from '@/views/download/lib/harness-film/harness-scene';

import { webpSize } from '../lib/webp-size';

/**
 * A Korean capture that is a copy of the English one must fail: captures of one screen in two
 * languages are never byte-identical. Size is read from the WebP header.
 */

const DIR = join(process.cwd(), 'public', 'gateway');

const read = (file: string, locale: string) =>
  readFileSync(join(process.cwd(), 'public', gatewayScreenSrc(file as never, locale)));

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

  for (const [door, { locales }] of Object.entries(DOOR_PICTURES)) {
    for (const locale of locales) {
      it(`the ${door} door's ${locale} pictures, after and before, exist and have the crop's size`, () => {
        for (const src of [doorPictureSrc(door as never, locale), doorBeforeSrc(door as never, locale)]) {
          const buffer = readFileSync(join(process.cwd(), 'public', src));
          expect(buffer.length, src).toBeGreaterThan(10_000);
          expect(webpSize(buffer), src).toEqual(DOOR_PICTURE_PIXELS);
        }
      });
    }
    if (locales.length > 1) {
      it(`the ${door} door's pictures are not one file twice`, () => {
        const [first, ...rest] = locales.map((locale) => readFileSync(join(process.cwd(), 'public', doorPictureSrc(door as never, locale))));
        for (const other of rest) expect(other.equals(first!)).toBe(false);
      });
    }
  }

  it('no old capture without a locale and no unregistered capture remains', () => {
    const doorPictures = Object.values(DOOR_PICTURES).flatMap(({ file, locales }) =>
      locales.flatMap((locale) => [`${file}.${locale}.webp`, `${file}-before.${locale}.webp`]),
    );
    const expected = new Set(
      GATEWAY_SCREEN_FILES.flatMap((file) =>
        GATEWAY_SCREEN_LOCALES.map((locale) => `${file}.${locale}.webp`),
      ).concat(doorPictures).concat(
        STILL_NAMES.flatMap((name) =>
          STILL_LOCALES.map((locale) => stillSrc(name, locale).replace('/gateway/', '')),
        ),
      ),
    );
    const strays = readdirSync(DIR).filter((name) => !expected.has(name));
    expect(strays, 'a capture nobody reads only adds to the shipped size').toEqual([]);
  });

  it('a locale without a capture set reads the English captures', () => {
    expect(gatewayScreenSrc('git', 'ja')).toBe('/gateway/git.en.webp');
    expect(gatewayScreenSrc('git', 'ko')).toBe('/gateway/git.ko.webp');
  });
});
