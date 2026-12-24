import { describe, expect, it } from "vitest";

import { composite, contrastRatio, parseColor } from "../../../scripts/lib/design/contrast.mjs";
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

/**
 * Quaternary ink is licensed only up to static neutral backgrounds (the three base steps plus a single
 * overlay-1 on canvas or panel); text on anything above starts at tertiary. This recomputes the
 * boundary from globals.css.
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
const o1 = cssToken(css, "--color-overlay-1");
const o2 = cssToken(css, "--color-overlay-2");
const a14 = cssToken(css, "--color-indigo-a14");

const quaternary = cssToken(css, "--color-text-quaternary");
const tertiary = cssToken(css, "--color-text-tertiary");

describe("quaternary ink licence — down to the resting neutral backgrounds", () => {
  it("inside the licence: AA (4.5:1) on the bare three steps + overlay-1 over canvas/panel", () => {
    const licensed: Record<string, Rgba> = {
      canvas,
      panel,
      elevated,
      "canvas+overlay-1": stack(canvas, o1),
      "panel+overlay-1": stack(panel, o1),
    };
    for (const [name, bg] of Object.entries(licensed)) {
      const r = ratioOn(quaternary, bg);
      expect(r, `quaternary on ${name} is ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the prescription holds — tertiary is AA on every raised background measured this time", () => {
    const raised: Record<string, Rgba> = {
      "panel+overlay-2": stack(panel, o2),
      "indigo-a14∘panel": stack(panel, a14),
      "overlay-1∘indigo-a14∘panel": stack(panel, a14, o1),
      "elevated+overlay-1": stack(elevated, o1),
      frame,
      "frame+overlay-2": stack(frame, o2),
    };
    for (const [name, bg] of Object.entries(raised)) {
      const r = ratioOn(tertiary, bg);
      expect(r, `tertiary on ${name} is ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("a waiting card on the frame carries secondary ink, since tertiary fails there", () => {
    const card = stack(frame, cssToken(css, "--color-amber-source-a12"));
    expect(ratioOn(tertiary, card)).toBeLessThan(4.5);
    expect(ratioOn(cssToken(css, "--color-text-secondary"), card)).toBeGreaterThanOrEqual(4.5);
  });

  it("the frame is told apart from the rail and from the terminal it stands around", () => {
    for (const [name, bg] of Object.entries({ canvas, elevated })) expect(contrastRatio(frame as never, bg as never), name).toBeGreaterThanOrEqual(1.2);
  });

  it("the hierarchy gap remains — secondary/tertiary step ratio on canvas and panel ≥ 1.6", () => {
    const secondary = cssToken(css, "--color-text-secondary");
    for (const [name, bg] of Object.entries({ canvas, panel })) {
      const step = ratioOn(secondary, bg) / ratioOn(tertiary, bg);
      expect(step, `secondary/tertiary on ${name} is ${step.toFixed(2)}`).toBeGreaterThanOrEqual(1.6);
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
