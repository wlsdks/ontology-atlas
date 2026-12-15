import { describe, expect, it } from "vitest";

import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import { areasOverTheBound, derivationModel, PARITY_LOCALES, stepsPx, storefrontModel, type ParityLocale } from "@/tests/helpers/flat-layout-parity";

import type { DialModel } from "../dial/dial-shapes";

/**
 * The parity test's bound over a coarse grid of map areas, so a comparison the two runtimes' rounding
 * decides fails in every unit run: the storefront sample and this repository's vault, with each of
 * the four locales' titles, at every width and height below. The dense grid runs on request
 * (`flat-layout-parity-sweep.perf.test.ts`).
 */
const WIDTHS_PX = stepsPx(600, 2000, 350);
const HEIGHTS_PX = stepsPx(280, 1100, 205);

const MODELS: readonly (readonly [string, (locale: ParityLocale) => DialModel])[] = [
  ["the storefront sample", (locale) => storefrontModel(locale)],
  ["this repository's vault", () => derivationModel(frozenVaultDerivation())],
];

describe("the Rust layout places every coarsely swept area where the TypeScript layout does", () => {
  for (const [name, model] of MODELS) {
    for (const locale of PARITY_LOCALES) {
      it(`${name} in ${locale} titles`, () => {
        const over = areasOverTheBound(model(locale), locale, WIDTHS_PX, HEIGHTS_PX);
        for (const line of over) console.log(`${name}, ${locale}, ${line}`);
        expect(over, `${name}, ${locale}: areas over the bound`).toEqual([]);
      });
    }
  }
});
