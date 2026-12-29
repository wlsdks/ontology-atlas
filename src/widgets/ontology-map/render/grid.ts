/**
 * Colour-gate exemption (`ALLOWLIST` in `scripts/design/check-no-raw-color.mjs`): the vignette's
 * `rgba(3,3,4,...)` feeds `CanvasGradient.addColorStop()`, which cannot resolve `var(--...)`.
 * Do not add colours here. The vignette keeps a transparent centre so grid and dust show through.
 */

export interface GridPatternBuildInput {
  minorColor: string;
  majorColor: string;
  /** Base fill under the grid lines — same as `--map-canvas-bg-near`. */
  baseColor: string;
}

/** Builds the tiled blueprint-grid pattern once (24 px minor spacing, a major line every 5 cells); on mount and resize, never per frame. */
const GRID_MINOR_SPACING = 24;
const GRID_CELLS_PER_MAJOR = 5;

export function buildGridPattern(
  offscreenCanvas: HTMLCanvasElement,
  input: GridPatternBuildInput,
): CanvasPattern | null {
  const size = GRID_MINOR_SPACING * GRID_CELLS_PER_MAJOR;
  offscreenCanvas.width = size;
  offscreenCanvas.height = size;
  const tileCtx = offscreenCanvas.getContext("2d");
  if (!tileCtx) return null;

  tileCtx.fillStyle = input.baseColor;
  tileCtx.fillRect(0, 0, size, size);

  tileCtx.strokeStyle = input.minorColor;
  tileCtx.lineWidth = 1;
  for (let x = GRID_MINOR_SPACING; x < size; x += GRID_MINOR_SPACING) {
    tileCtx.beginPath();
    tileCtx.moveTo(x + 0.5, 0);
    tileCtx.lineTo(x + 0.5, size);
    tileCtx.stroke();
  }
  for (let y = GRID_MINOR_SPACING; y < size; y += GRID_MINOR_SPACING) {
    tileCtx.beginPath();
    tileCtx.moveTo(0, y + 0.5);
    tileCtx.lineTo(size, y + 0.5);
    tileCtx.stroke();
  }

  // the tile's own top/left edge becomes the "major" line once tiled/repeated
  tileCtx.strokeStyle = input.majorColor;
  tileCtx.beginPath();
  tileCtx.moveTo(0.5, 0);
  tileCtx.lineTo(0.5, size);
  tileCtx.stroke();
  tileCtx.beginPath();
  tileCtx.moveTo(0, 0.5);
  tileCtx.lineTo(size, 0.5);
  tileCtx.stroke();

  return tileCtx.createPattern(offscreenCanvas, "repeat");
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = parseInt(hex.slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

/** Linear RGB lerp between two `#rrggbb` colours. */
export function lerpColorHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const r = Math.round(a.r + (b.r - a.r) * t);
  const g = Math.round(a.g + (b.g - a.g) * t);
  const bl = Math.round(a.b + (b.b - a.b) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

/** `vignetteBaseAlpha + vignetteFarAlpha * farT` — the vignette's far-edge opacity at this altitude. */
export function computeVignetteAlpha(baseAlpha: number, farAlpha: number, farT: number): number {
  return baseAlpha + farAlpha * farT;
}

export interface BackgroundDrawState {
  viewportWidth: number;
  viewportHeight: number;
  farT: number;
  gridPattern: CanvasPattern | null;
  /**
   * Screen position of the world origin, anchoring the blueprint grid to the world, not the display,
   * so panning gives parallax instead of marks sliding on glass.
   */
  originX: number;
  originY: number;
}

/** Major-line spacing of the tile built by `buildGridPattern` (24px minor × 5). */
export const GRID_TILE_PX = 120;

/** Positive modulo — `%` alone keeps the sign, which would jump the grid a whole tile when the origin goes negative. */
export function wrapToTile(offset: number, tile: number): number {
  if (tile <= 0) return 0;
  return ((offset % tile) + tile) % tile;
}

export interface BackgroundTokens {
  canvasBgNear: string;
  canvasBgFar: string;
  vignetteBaseAlpha: number;
  vignetteFarAlpha: number;
}

/*
 * Caches the base colour string and the vignette gradient: both depend only on the colour
 * tokens, farT and viewport, so they are rebuilt only when an input changes.
 */
let bgBaseCacheKeyNear = "";
let bgBaseCacheKeyFar = "";
let bgBaseCacheFarT = -1;
let bgBaseCache = "";
let vignetteCacheW = -1;
let vignetteCacheH = -1;
let vignetteCacheAlpha = -1;
let vignetteCache: CanvasGradient | null = null;

export function draw(ctx: CanvasRenderingContext2D, state: BackgroundDrawState, tokens: BackgroundTokens): void {
  const { viewportWidth: w, viewportHeight: h, farT, gridPattern } = state;

  if (bgBaseCacheKeyNear !== tokens.canvasBgNear || bgBaseCacheKeyFar !== tokens.canvasBgFar || bgBaseCacheFarT !== farT) {
    bgBaseCacheKeyNear = tokens.canvasBgNear;
    bgBaseCacheKeyFar = tokens.canvasBgFar;
    bgBaseCacheFarT = farT;
    bgBaseCache = lerpColorHex(tokens.canvasBgNear, tokens.canvasBgFar, farT);
  }
  const bgBase = bgBaseCache;
  ctx.fillStyle = bgBase;
  ctx.fillRect(0, 0, w, h);

  if (farT < 0.98) {
    ctx.globalAlpha = 1 - farT;
    ctx.fillStyle = gridPattern ?? bgBase;
    const ox = wrapToTile(state.originX, GRID_TILE_PX);
    const oy = wrapToTile(state.originY, GRID_TILE_PX);
    ctx.save();
    ctx.translate(ox - GRID_TILE_PX, oy - GRID_TILE_PX);
    ctx.fillRect(0, 0, w + GRID_TILE_PX * 2, h + GRID_TILE_PX * 2);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // A transparent-centre gradient: an opaque full-canvas vignette would erase the grid and dust layers painted above.
  const vignetteAlpha = computeVignetteAlpha(tokens.vignetteBaseAlpha, tokens.vignetteFarAlpha, farT);
  if (vignetteCache === null || vignetteCacheW !== w || vignetteCacheH !== h || vignetteCacheAlpha !== vignetteAlpha) {
    const vignette = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.max(w, h) * 0.22,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72,
    );
    vignette.addColorStop(0, "rgba(3,3,4,0)");
    vignette.addColorStop(1, `rgba(3,3,4,${vignetteAlpha})`);
    vignetteCacheW = w;
    vignetteCacheH = h;
    vignetteCacheAlpha = vignetteAlpha;
    vignetteCache = vignette;
  }
  ctx.fillStyle = vignetteCache;
  ctx.fillRect(0, 0, w, h);
}
