import widths from "../../fixtures/map-vault/product-text-widths.json";

type WeightWidths = { advance: Record<string, number>; kern: Record<string, number> };
const BY_WEIGHT = widths.byWeight as unknown as Record<string, WeightWidths>;
const WEIGHTS = Object.keys(BY_WEIGHT).map(Number);

/** A weight and size out of a canvas font string, whose family is always the product's. */
function readFont(font: string): { weight: WeightWidths; px: number } {
  const [, weight = "400", px = "10"] = /^(\d+)?\s*([\d.]+)px/.exec(font) ?? [];
  const nearest = WEIGHTS.reduce((a, b) => (Math.abs(b - Number(weight)) < Math.abs(a - Number(weight)) ? b : a));
  return { weight: BY_WEIGHT[nearest]!, px: Number(px) };
}

/**
 * The width the app's own font sets `text` at, px: the advances and kerning steps recorded from the
 * browser (`flat-map-surroundings.probe.ts`), scaled to the size. A character the record lacks is
 * refused, since a guessed width would move every name's box. O(characters).
 */
export function productTextWidth(text: string, font: string): number {
  const { weight, px } = readFont(font);
  let units = 0;
  let before = "";
  for (const ch of text) {
    const advance = weight.advance[ch];
    if (advance === undefined) throw new Error(`product-text-widths.json has no width for ${JSON.stringify(ch)}: record it again`);
    units += advance + (weight.kern[before + ch] ?? 0);
    before = ch;
  }
  return (units * px) / widths.unitsPerSize;
}
