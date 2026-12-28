import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { webpSize } from '../lib/webp-size';

/**
 * The one screen the website serves as a picture, for the READMEs and its structured data. A Korean
 * capture that is a copy of the English one must fail: two languages are never byte-identical.
 */
const DIR = join(process.cwd(), 'public', 'gateway');

describe('gateway screen captures: one per locale', () => {
  it('holds the Git screen in English and Korean, whole, and nothing no page or README reads', () => {
    expect(readdirSync(DIR).sort()).toEqual(['git.en.webp', 'git.ko.webp']);
    const [english, korean] = ['en', 'ko'].map((locale) => readFileSync(join(DIR, `git.${locale}.webp`)));
    // A whole app window, 1336x860 CSS pixels at scale 2.
    for (const picture of [english!, korean!]) expect(webpSize(picture)).toEqual({ width: 2672, height: 1720 });
    expect(korean!.equals(english!), 'a Korean reader sees the English screen').toBe(false);
  });
});
