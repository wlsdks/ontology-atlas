import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  isSampleLayoutStale,
  loadSampleLayoutModules,
  planSampleLayout,
  SAMPLE_LAYOUT_COMMAND,
} from '../../../../../scripts/web/sample-layout/write-sample-layout.mjs';
import { SAMPLE_LAYOUT_FRAMES, type SampleLayoutLocale } from './sample-layout-frames';
import type { SampleLayoutFile } from './sample-flat-layout-source';

/**
 * `/sample` draws positions Rust wrote ahead of time, so they must have been written from what the
 * page draws today: the sample, the world build's model and title blocks, the tokens, the frames,
 * the font and the Rust layout. Reads files only; no program runs.
 */
const modules = await loadSampleLayoutModules((file: string) => import(/* @vite-ignore */ file));

describe('the /sample positions files', () => {
  for (const locale of Object.keys(SAMPLE_LAYOUT_FRAMES) as SampleLayoutLocale[]) {
    it(`were written from today's inputs for ${locale}`, async () => {
      const plan = await planSampleLayout(modules, locale);
      expect(isSampleLayoutStale(plan), `storefront.${locale}.json is stale: run \`${SAMPLE_LAYOUT_COMMAND}\` and commit the files it writes`).toBe(false);

      const file = JSON.parse(readFileSync(join(import.meta.dirname, `storefront.${locale}.json`), 'utf8')) as SampleLayoutFile;
      expect(file.model, 'the page would refuse the file for the request it sends').toBe(plan.modelDigest);
      expect(Object.keys(file.frames)).toEqual(SAMPLE_LAYOUT_FRAMES[locale].map((frame) => frame.name));
    });
  }
});
