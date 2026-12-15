// @vitest-environment node
import { describe, expect, it } from "vitest";

import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import { areasOverTheBound, derivationModel, PARITY_LOCALES, stepsPx, storefrontModel, type ParityLocale } from "@/tests/helpers/flat-layout-parity";

import type { DialModel } from "../dial/dial-shapes";

/**
 * The parity test's bound over a dense grid of map areas: the storefront sample and this
 * repository's vault, with each of the four locales' titles, at every width and height below.
 * `flat-layout-parity-sweep.test.ts` holds a coarse grid in every unit run; this one lays out 14,160
 * areas a side, so it runs only on request, with the layout program built
 * (`node scripts/packaging/build-site-data.mjs`), which the perf lane does not build:
 * `FLAT_LAYOUT_SWEEP=1 pnpm test:perf src/widgets/ontology-map/flat-graph/flat-layout-parity-sweep.perf.test.ts`.
 * Each case logs every area over the bound before it fails.
 */
const WIDTHS_PX = stepsPx(600, 2000, 100);
const HEIGHTS_PX = stepsPx(280, 1100, 7);

const MODELS: readonly (readonly [string, (locale: ParityLocale) => DialModel])[] = [
  ["the storefront sample", (locale) => storefrontModel(locale)],
  ["this repository's vault", () => derivationModel(frozenVaultDerivation())],
];

describe.runIf(process.env.FLAT_LAYOUT_SWEEP)("the Rust layout places every densely swept area where the TypeScript layout does", () => {
  for (const [name, model] of MODELS) {
    for (const locale of PARITY_LOCALES) {
      for (const width of WIDTHS_PX) {
        it(`${name} in ${locale} titles at ${width} px wide`, () => {
          const over = areasOverTheBound(model(locale), locale, [width], HEIGHTS_PX);
          for (const line of over) console.log(`${name}, ${locale}, ${line}`);
          expect(over, `${name}, ${locale}, ${width} px wide: areas over the bound`).toEqual([]);
        });
      }
    }
  }
});
