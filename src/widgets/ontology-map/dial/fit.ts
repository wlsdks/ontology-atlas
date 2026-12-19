import type { DialModel, DialScene, DialTokens, MeasureText, Pad } from "./dial-shapes";
import { branchTextStyle } from "./branches/text";

/** The room an open branch's names take round it. */
export function dialOverviewPad(scene: DialScene, model: DialModel, measure: MeasureText, tokens: DialTokens): Pad {
  const { font } = branchTextStyle("capability", "capability", tokens.labelScale);
  let left = tokens.chipMaxPx;
  let right = tokens.chipMaxPx;
  const previewRows = scene.branchPreviewRows ?? 0;
  for (const c of scene.clusters) for (const it of c.items.slice(0, previewRows)) {
    const width = Math.min(tokens.nameMaxPx, measure(model.capabilityById.get(it.id)?.label ?? "", font)) + tokens.ledgerGapPx + tokens.chipMinPx;
    if (c.branchSide === 1) right = Math.max(right, width);
    else left = Math.max(left, width);
  }
  const side = Math.max(left, right);
  return { left: side, right: side, top: tokens.ledgerGapPx, bottom: tokens.ledgerGapPx };
}

export function createMeasureText(): MeasureText {
  let ctx: CanvasRenderingContext2D | null | undefined;
  const memo = new Map<string, number>();
  return (text, font) => {
    const key = `${font}\0${text}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    if (ctx === undefined) ctx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    let width: number;
    if (ctx) {
      ctx.font = font;
      width = ctx.measureText(text).width;
    } else {
      width = text.length * (Number.parseFloat(font.split(" ")[1] ?? "10") || 10) * 0.6;
    }
    memo.set(key, width);
    return width;
  };
}
