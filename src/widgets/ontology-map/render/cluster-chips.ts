/**
 * Pure Canvas 2D drawing of the chip standing in for a collapsed parent's children: neutral surface
 * plus the single indigo (`docs/DESIGN-SYSTEM.md`). Hit-testing and drawing must use the same
 * rectangle, so `clusterChipRect`, `clusterChipLabel` and `clusterChipScale` are the single source;
 * they live in `cluster-chips/control-placement.ts`.
 */

import { FONT_WEIGHT } from "@/shared/ui/tokens/font-weight";
import { lerpColorHex } from "./grid";
import {
  BAR_FONT_SIZE,
  clusterBarLabel,
  clusterBarRect,
  clusterChipLabel,
  clusterChipRect,
  clusterControlForm,
  type ClusterChipDrawInput,
} from "./cluster-chips/control-placement";

const CHIP_FONT_SIZE = 13;
/** The bar uses the body stack, not mono: mono has no Hangul and falls back, which makes the width estimator in `cluster-chips/text-width.ts` unknowable. */
const BAR_FONT_FAMILY = "-apple-system, 'SF Pro Text', sans-serif";

/** An opaque plate with a verb: the bar overlaps nodes by design, and a translucent plate lets edges and numerals bleed between letters. */
function drawClusterBar(
  ctx: CanvasRenderingContext2D,
  input: ClusterChipDrawInput,
  parent: NonNullable<ClusterChipDrawInput["parent"]>,
  colors: ClusterChipColors,
): void {
  const scale = input.scale ?? 1;
  const label = clusterBarLabel(input);
  const rect = clusterBarRect(parent.screenX, parent.screenY, parent.screenRadius, label, scale);

  // A tighter radius than the pill tells the docked bar from the floating pill by silhouette.
  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 7 * scale);
  ctx.fillStyle = input.hovered ? colors.hoverSurface : colors.surface;
  ctx.fill();
  ctx.lineWidth = input.hovered ? 1.5 : 1;
  ctx.strokeStyle = input.hovered ? colors.hoverBorder : colors.border;
  ctx.stroke();

  // Centred without measuring: `clusterBarRect` is the only ruler.
  ctx.font = `${FONT_WEIGHT.strong} ${BAR_FONT_SIZE * scale}px ${BAR_FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = input.hovered ? colors.hoverInk : colors.barInk;
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5 * scale);
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}

export interface ClusterChipColors {
  surface: string;
  /** Rest hairline border (neutral nodeStrokeDomain) — never competes with selection indigo. */
  border: string;
  plusInk: string;
  numeralInk: string;
  /** Rest ink of the bar's text: the bar is summoned after selection, so the permanent-chrome ink would be unreadably darker than a background node's outline. */
  barInk: string;
  hoverSurface: string;
  hoverBorder: string;
  hoverInk: string;
}

/** Manual rounded-rect path — `ctx.roundRect` is missing in jsdom and similar. */
function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** Draws one control at the caller's `ctx.globalAlpha` (the parent's tier alpha). */
export function drawClusterChip(
  ctx: CanvasRenderingContext2D,
  input: ClusterChipDrawInput,
  colors: ClusterChipColors,
): void {
  const form = clusterControlForm({ focused: input.focused, dockable: input.parent !== undefined });
  if (form === "none") return;
  if (input.parent !== undefined) {
    drawClusterBar(ctx, input, input.parent, colors);
    return;
  }

  const scale = input.scale ?? 1;
  const { screenX, screenY } = input;
  const rect = clusterChipRect(screenX, screenY, clusterChipLabel(input.count), scale);

  // Hover easing is colour only: quiet neutral waking to indigo; no transform, zoom step or glow.
  const t = input.hoverT ?? (input.hovered ? 1 : 0);
  const mix = (rest: string, hover: string): string =>
    t <= 0 ? rest : t >= 1 ? hover : lerpColorHex(rest, hover, t);
  const surface = mix(colors.surface, colors.hoverSurface);
  const border = mix(colors.border, colors.hoverBorder);
  const plusColor = mix(colors.plusInk, colors.hoverInk);
  const numColor = mix(colors.numeralInk, colors.hoverInk);

  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rect.h / 2);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.lineWidth = input.hovered ? 1.5 : 1;
  ctx.strokeStyle = border;
  ctx.stroke();

  // `＋` indigo, numeral neutral, caret in the border ink; the hit box comes from the rect above, so the text centres freely.
  ctx.font = `${FONT_WEIGHT.strong} ${CHIP_FONT_SIZE * scale}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const plus = "+";
  const countText = String(input.count);
  const caret = ` ${input.hovered ? "⌄" : "›"}`;
  const plusW = ctx.measureText(plus).width;
  const numW = ctx.measureText(countText).width;
  const caretW = ctx.measureText(caret).width;
  const ty = screenY + 0.5 * scale;
  let tx = screenX - (plusW + numW + caretW) / 2;
  ctx.fillStyle = plusColor;
  ctx.fillText(plus, tx, ty);
  tx += plusW;
  ctx.fillStyle = numColor;
  ctx.fillText(countText, tx, ty);
  tx += numW;
  ctx.fillStyle = border;
  ctx.fillText(caret, tx, ty);
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}
