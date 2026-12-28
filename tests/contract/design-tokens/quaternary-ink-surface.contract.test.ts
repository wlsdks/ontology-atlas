import { describe, expect, it } from "vitest";

import { composite, contrastRatio, parseColor } from "../../../scripts/lib/design/contrast.mjs";
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

/**
 * Quaternary ink is licensed on every resting ground up to a card on the page's sheet, each with one
 * overlay-1; an open row, a chosen place and a button start at tertiary. This recomputes the boundary
 * from globals.css.
 */

type Rgba = readonly number[];

function cssToken(css: string, name: string): Rgba {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(css);
  if (!m) throw new Error(`${name} is missing from globals.css`);
  const v = m[1].trim();
  if (v.startsWith("var(")) return cssToken(css, v.slice(4, -1).trim());
  const parsed = parseColor(v);
  if (!parsed) throw new Error(`cannot read the value of ${name} (${v}) as a colour`);
  return parsed as Rgba;
}

const css = readGlobalCss();
const stack = (...layers: Rgba[]) =>
  layers.reduce((bg, fg) => composite(fg as never, bg as never) as unknown as Rgba);
const ratioOn = (ink: Rgba, bg: Rgba) =>
  contrastRatio(composite(ink as never, bg as never), bg as never);

const canvas = cssToken(css, "--color-canvas");
const panel = cssToken(css, "--color-panel");
const elevated = cssToken(css, "--color-elevated");
const frame = cssToken(css, "--color-frame");
const raised = cssToken(css, "--color-raised");
const sheetPanel = cssToken(css, "--sheet-panel");
const o1 = cssToken(css, "--color-overlay-1");
const o2 = cssToken(css, "--color-overlay-2");
const a14 = cssToken(css, "--color-indigo-a14");

const quaternary = cssToken(css, "--color-text-quaternary");
const tertiary = cssToken(css, "--color-text-tertiary");

describe("quaternary ink licence — down to the resting neutral backgrounds", () => {
  it("inside the licence: AA (4.5:1) on the frame, a panel, the sheet and a card, bare or under overlay-1", () => {
    const licensed: Record<string, Rgba> = {
      canvas,
      panel,
      elevated,
      sheetPanel,
      frame,
      "canvas+overlay-1": stack(canvas, o1),
      "panel+overlay-1": stack(panel, o1),
      "elevated+overlay-1": stack(elevated, o1),
      "sheetPanel+overlay-1": stack(sheetPanel, o1),
      "frame+overlay-1": stack(frame, o1),
    };
    for (const [name, bg] of Object.entries(licensed)) {
      const r = ratioOn(quaternary, bg);
      expect(r, `quaternary on ${name} is ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("outside it: an open row, a chosen place or a button is too light for it", () => {
    expect(ratioOn(quaternary, raised)).toBeLessThan(4.5);
    expect(ratioOn(tertiary, raised)).toBeGreaterThanOrEqual(4.5);
  });

  it("the prescription holds — tertiary is AA on every raised background measured this time", () => {
    const above: Record<string, Rgba> = {
      "panel+overlay-2": stack(panel, o2),
      "indigo-a14∘panel": stack(panel, a14),
      "overlay-1∘indigo-a14∘panel": stack(panel, a14, o1),
      "elevated+overlay-1": stack(elevated, o1),
      "elevated+overlay-2": stack(elevated, o2),
      "sheetPanel+overlay-2": stack(sheetPanel, o2),
      "frame+overlay-2": stack(frame, o2),
      "raised+overlay-1": stack(raised, o1),
    };
    for (const [name, bg] of Object.entries(above)) {
      const r = ratioOn(tertiary, bg);
      expect(r, `tertiary on ${name} is ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("a waiting card keeps tertiary readable, and quaternary not", () => {
    const card = stack(frame, cssToken(css, "--color-amber-source-a12"));
    expect(ratioOn(tertiary, card)).toBeGreaterThanOrEqual(4.5);
    expect(ratioOn(quaternary, card)).toBeLessThan(4.5);
  });

  it("each ground is told apart from the one it lies on: sheet on frame, card on sheet, open row on card", () => {
    for (const [name, [upper, lower]] of Object.entries({ sheet: [elevated, canvas], card: [frame, elevated], "open row": [raised, frame] } as const)) {
      expect(contrastRatio(upper as never, lower as never), name).toBeGreaterThanOrEqual(1.12);
    }
  });

  it("the hierarchy gap remains — secondary/tertiary step ratio on the frame and the sheet ≥ 1.35", () => {
    const secondary = cssToken(css, "--color-text-secondary");
    for (const [name, bg] of Object.entries({ canvas, elevated })) {
      const step = ratioOn(secondary, bg) / ratioOn(tertiary, bg);
      expect(step, `secondary/tertiary on ${name} is ${step.toFixed(2)}`).toBeGreaterThanOrEqual(1.35);
    }
  });

  it("the hierarchy gap remains — tertiary/quaternary step ratio on panel ≥ 1.06", () => {
    /*
     * The lowest tertiary/quaternary step ratio accepted on this ramp is 1.06 (the map panel ramp); below
     * it the hierarchy is dug into.
     */
    const step = ratioOn(tertiary, panel) / ratioOn(quaternary, panel);
    expect(step).toBeGreaterThanOrEqual(1.06);
  });
});
