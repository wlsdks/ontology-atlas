// @vitest-environment node
import { describe, expect, it } from "vitest";

import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import {
  bothLayouts,
  derivationModel,
  frameOf,
  PARITY_LOCALES,
  parityOf,
  storefrontModel,
  TIGHT_LARGEST,
  TIGHT_P95,
  type ParityLocale,
} from "@/tests/helpers/flat-layout-parity";

import type { DialModel } from "../dial/dial-shapes";

/**
 * The parity test's bound over a grid of map areas: the storefront sample and this repository's
 * vault, with each of the four locales' titles, at every width and height below. It lays out
 * 1,344 areas a side, so it runs only on request, with the layout program built
 * (`node scripts/packaging/build-site-data.mjs`), which the perf lane does not build:
 * `FLAT_LAYOUT_SWEEP=1 pnpm test:perf src/widgets/ontology-map/flat-graph/flat-layout-parity-sweep.perf.test.ts`.
 * Each case logs every area over the bound before it fails.
 */
const WIDTHS_PX = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000];
const HEIGHT_FROM_PX = 280;
const HEIGHT_TO_PX = 1100;
const HEIGHT_STEP_PX = 41;
const HEIGHTS_PX = Array.from({ length: Math.floor((HEIGHT_TO_PX - HEIGHT_FROM_PX) / HEIGHT_STEP_PX) + 1 }, (_, k) => HEIGHT_FROM_PX + k * HEIGHT_STEP_PX);

const MODELS: readonly (readonly [string, (locale: ParityLocale) => DialModel])[] = [
  ["the storefront sample", (locale) => storefrontModel(locale)],
  ["this repository's vault", () => derivationModel(frozenVaultDerivation())],
];

const CASES = MODELS.flatMap(([name, model]) => PARITY_LOCALES.flatMap((locale) => WIDTHS_PX.map((width) => ({ name, model, locale, width }))));

describe.runIf(process.env.FLAT_LAYOUT_SWEEP)("the Rust layout places every swept area where the TypeScript layout does", () => {
  it.each(CASES)("$name in $locale titles at $width px wide", ({ name, model: modelIn, locale, width }) => {
    const model = modelIn(locale);
    const titled = frameOf(model, null, locale);
    const over: string[] = [];
    for (const height of HEIGHTS_PX) {
      const { typescript, rust } = bothLayouts(model, { ...titled, areaPx: { width, height } }, null);
      const parity = parityOf(typescript, rust);
      if (parity.p95 > TIGHT_P95 || parity.largest > TIGHT_LARGEST) {
        over.push(`${width}x${height}: p95 ${parity.p95.toExponential(3)}, largest ${parity.largest.toExponential(3)} (${parity.farthest[0]!.id}); fitted at ${typescript.fittedAt?.worldPerPx} / ${typescript.fittedAt?.memberWorldPerPx}, Rust ${rust.fittedAt?.worldPerPx} / ${rust.fittedAt?.memberWorldPerPx}`);
      }
    }
    for (const line of over) console.log(`${name}, ${locale}, ${line}`);
    expect(over, `${name}, ${locale}, ${width} px wide: areas over the bound`).toEqual([]);
  });
});
