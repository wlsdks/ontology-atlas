import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { formatValues, lightRegions, paintValues, parseValuesArgs, percentiles, summarizeValues, toValues, weightCentre } from "./ui-values.mjs";

const SCRATCH = mkdtempSync(path.join(tmpdir(), "ui-values-test-"));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

test("reads images, a width and two rising cuts, and refuses the rest", () => {
  writeFileSync(path.join(SCRATCH, "a.png"), "");
  const options = parseValuesArgs(["--", "a.png", "--width=320", "--cuts=50,90"], { cwd: SCRATCH });
  assert.equal(options.images[0], path.join(SCRATCH, "a.png"));
  assert.deepEqual([options.width, options.cuts], [320, [50, 90]]);
  for (const argv of [[], ["none.png"], ["a.png", "--wide"], ["a.png", "--width=0"], ["a.png", "--cuts=90,50"], ["a.png", "--cuts=0,50"]]) {
    assert.throws(() => parseValuesArgs(argv, { cwd: SCRATCH }));
  }
});

test("splits lightness into three values at the percentiles", () => {
  const lightness = Uint8Array.from({ length: 100 }, (_, index) => index);
  const cuts = percentiles(lightness, [60, 93]);
  assert.deepEqual(cuts, [60, 93]);
  const values = toValues(lightness, cuts);
  assert.deepEqual([values[60], values[61], values[92], values[93]], [0, 1, 1, 2]);
});

test("an even picture has one value and its weight in the middle", () => {
  const lightness = new Uint8Array(4 * 3).fill(30);
  assert.equal(new Set(toValues(lightness, percentiles(lightness, [60, 93]))).size, 1);
  assert.deepEqual(weightCentre(lightness, 4), { x: 1.5, y: 1 });
});

test("the weight centre leans to the part that stands out", () => {
  // A dark 10x10 picture with one light square in its top right corner.
  const lightness = new Uint8Array(100).fill(20);
  for (const y of [1, 2]) for (const x of [7, 8]) lightness[y * 10 + x] = 250;
  const centre = weightCentre(lightness, 10);
  assert.ok(centre.x > 6 && centre.y < 3, JSON.stringify(centre));
});

test("names the light regions largest first, apart when they do not touch", () => {
  // Two light blocks on dark ground: three pixels on the left, one on the right.
  const values = Uint8Array.from([2, 2, 0, 0, 2, 0, 2, 0, 0, 0, 0, 0]);
  const regions = lightRegions(values, 6);
  assert.deepEqual(regions.map(({ pixels, left, top, right, bottom }) => [pixels, left, top, right, bottom]), [
    [3, 0, 0, 1, 1],
    [1, 4, 0, 4, 0],
  ]);
});

test("reports shares, the centre and regions in words, and paints the values", () => {
  const lightness = new Uint8Array(100).fill(20);
  for (let x = 0; x < 10; x++) lightness[90 + x] = 250;
  const summary = summarizeValues(lightness, 10, [60, 93]);
  assert.equal(summary.lightShare, 10);
  assert.equal(summary.regions[0].at, "0–100% across, 90–100% down");
  assert.match(formatValues("in.png", "out.png", summary), /light value 10% · weight centre \d+% across, \d+% down\n {2}light region 1: 10% of the picture/);
  const pixels = paintValues(summary, 10);
  assert.equal(pixels.length, 300);
  assert.deepEqual([...pixels.slice(0, 3)], [24, 24, 24]);
});
