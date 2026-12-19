import { expect, it } from "vitest";

import { productTextWidth } from "../../../../../tests/helpers/map-motion/product-text-widths";
import widths from "../../../../../tests/fixtures/map-vault/product-text-widths.json";

/** Far below what moves a name's box against another: the record rounds an advance to a ten-thousandth of the text size. */
const WITHIN_PX = 0.05;

it("sets every recorded text as wide as the browser set it", () => {
  expect(widths.samples.length).toBeGreaterThan(30);
  const off = widths.samples.flatMap(({ weight, px, text, width }) => {
    const own = productTextWidth(text, `${weight} ${px}px Pretendard`);
    return Math.abs(own - width) > WITHIN_PX ? [`${text} at ${weight} ${px}px: ${own.toFixed(3)}, the browser ${width}`] : [];
  });
  expect(off).toEqual([]);
});

it("refuses a character the record lacks", () => {
  expect(() => productTextWidth("한", "400 13px Pretendard")).toThrow(/has no width for/);
});
