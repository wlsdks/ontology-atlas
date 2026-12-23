import type { TileTrust } from "../model/board/trust-board";
import type { HexBoardTokens } from "../tokens/read-hex-board-tokens";

export type RGB = readonly [number, number, number];

export const BLACK: RGB = [0, 0, 0];
export const WHITE: RGB = [255, 255, 255];
export const WALL_SHADE = [0.58, 0.44, 0.3] as const;

const parsed = new Map<string, { rgb: RGB; a: number } | null>();

function parse(css: string): { rgb: RGB; a: number } | null {
  const hit = parsed.get(css);
  if (hit !== undefined) return hit;
  const s = css.trim();
  let out: { rgb: RGB; a: number } | null = null;
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (hex) {
    const h = hex[1]!.length <= 4 ? [...hex[1]!].map((d) => d + d).join("") : hex[1]!;
    const n = parseInt(h.slice(0, 6), 16);
    out = { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  } else {
    const rgbMatch = /^rgba?\(([^)]+)\)$/i.exec(s);
    const parts = rgbMatch ? rgbMatch[1]!.split(/[\s,/]+/).filter(Boolean) : [];
    const parseChannel = (v: string, scale: number) => (v.endsWith("%") ? (Number(v.slice(0, -1)) / 100) * scale : Number(v));
    const p = parts.map((v, i) => parseChannel(v, i < 3 ? 255 : 1));
    if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) {
      out = { rgb: [p[0]!, p[1]!, p[2]!], a: p.length > 3 && Number.isFinite(p[3]!) ? p[3]! : 1 };
    }
  }
  parsed.set(css, out);
  return out;
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function cssOf(c: RGB): string {
  return `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
}

function read(css: string): { rgb: RGB; a: number } {
  const p = parse(css);
  if (!p) throw new Error(`Hex board tone cannot read "${css}"`);
  return p;
}

export function rgbOf(css: string): RGB {
  return read(css).rgb;
}

export function solid(css: string, ground: RGB, alphaScale = 1): RGB {
  const p = read(css);
  return mix(ground, p.rgb, Math.min(1, p.a * alphaScale));
}

interface Material {
  topCss: string;
  walls: readonly [string, string, string];
  bevelLight: string;
  bevelShade: string;
}

const materials = new WeakMap<HexBoardTokens, Map<string, Material>>();

function material(T: HexBoardTokens, key: string, light: number, tops: () => [RGB, RGB]): Material {
  let m = materials.get(T);
  if (!m) materials.set(T, (m = new Map()));
  const q = Math.round(light * 16) / 16;
  const k = `${key}|${q}`;
  let hit = m.get(k);
  if (!hit) {
    const [flatTop, litTop] = tops();
    const top = mix(flatTop, litTop, q);
    hit = {
      topCss: cssOf(top),
      walls: [cssOf(mix(top, BLACK, WALL_SHADE[0])), cssOf(mix(top, BLACK, WALL_SHADE[1])), cssOf(mix(top, BLACK, WALL_SHADE[2]))],
      bevelLight: cssOf(solid(T.bevel[0], top)),
      bevelShade: cssOf(solid(T.bevel[1], top)),
    };
    m.set(k, hit);
  }
  return hit;
}

const tones = new WeakMap<HexBoardTokens, Map<string, string>>();

export function tone(T: HexBoardTokens, key: string, make: () => string): string {
  let m = tones.get(T);
  if (!m) tones.set(T, (m = new Map()));
  let v = m.get(key);
  if (v === undefined) m.set(key, (v = make()));
  return v;
}

export function tileMaterial(
  T: HexBoardTokens,
  kind: "project" | "domain" | "capability",
  trust: TileTrust,
  selected: boolean,
  hovered: boolean,
  light: number,
): Material {
  if (selected || kind !== "capability") {
    return material(T, selected ? "sel" : "title", light, () => {
      const ground = rgbOf(T.ground);
      const pair = selected ? T.faceSelected : T.faceDomain;
      const flat = mix(solid(pair[0], ground), solid(pair[1], ground), 0.5);
      return [flat, mix(flat, WHITE, 0.07)];
    });
  }
  return material(T, `${trust}|${hovered ? "hover" : "rest"}`, light, () => {
    const ground = rgbOf(T.ground);
    const changed = trust === "changed";
    const base = solid(changed ? (hovered ? T.faceChangedHover : T.faceChanged) : hovered ? T.faceHover : T.face, ground);
    const lit = changed ? mix(base, solid(T.stale, ground), 0.08) : trust === "matches" ? mix(mix(base, solid(T.accent, ground), 0.2), WHITE, 0.03) : mix(base, BLACK, 0.12);
    return [mix(base, BLACK, 0.05), lit];
  });
}

/** A capability tile's resting rim: amber where its code changed, strongest on the tiles to check first; dashed where nothing was compared. */
export function trustRim(T: HexBoardTokens, trust: TileTrust, checkFirst: boolean, neutral: string): { color: string; width: number; dashed: boolean; alpha: number } {
  if (trust === "changed") return checkFirst ? { color: T.stale, width: 2.2, dashed: false, alpha: 1 } : { color: T.stale, width: 1.2, dashed: false, alpha: CHANGED_RIM_ALPHA };
  if (trust === "unchecked") return { color: T.rimUnknown, width: 1, dashed: true, alpha: 1 };
  return { color: neutral, width: 1, dashed: false, alpha: 1 };
}

/** The project's second ring, stronger than a domain's (0.35), so the root tile reads apart in the same ink. */
export const PROJECT_INNER_RING_ALPHA = 0.8;

/** A changed tile outside "check first" keeps its amber rim a step back, so the numbered five lead. */
const CHANGED_RIM_ALPHA = 0.4;

const hatchTiles = new Map<string, HTMLCanvasElement>();
const hatchPatterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

export function hatch(ctx: CanvasRenderingContext2D, base: string, line: string): CanvasPattern | string {
  if (typeof document === "undefined") return base;
  const key = `${base}|${line}`;
  let byCtx = hatchPatterns.get(ctx);
  if (!byCtx) hatchPatterns.set(ctx, (byCtx = new Map()));
  const hit = byCtx.get(key);
  if (hit) return hit;
  let tile = hatchTiles.get(key);
  if (!tile) {
    tile = document.createElement("canvas");
    tile.width = 6;
    tile.height = 6;
    const g = tile.getContext("2d");
    if (!g) return base;
    g.fillStyle = base;
    g.fillRect(0, 0, 6, 6);
    g.strokeStyle = line;
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-1, 7);
    g.lineTo(7, -1);
    g.moveTo(-1, 1);
    g.lineTo(1, -1);
    g.moveTo(5, 7);
    g.lineTo(7, 5);
    g.stroke();
    hatchTiles.set(key, tile);
  }
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return base;
  byCtx.set(key, pattern);
  return pattern;
}
