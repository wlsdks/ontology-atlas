import type { HexBoardLayout, HexTile } from "../hex-board-shapes";
import { hexHalfWidthAt, SQRT3 } from "../hex-grid";
import { HEX_BAND_NAMES, HEX_MAX_RADIUS, hexGutter } from "./hex-bands";

/** So the renderer answers with its real fonts. */
export type HexTextRole = "capability" | "capabilityStrong" | "domain" | "meta" | "project" | "mono" | "plate" | "plateMeta";

/** CSS px per role; the floor is 11 px (spec §5). */
export const HEX_TYPE = {
  capability: 11.5,
  domain: 14,
  meta: 11,
  project: 13,
  mono: 11,
  plate: 12,
  plateMeta: 11,
} as const;

export type HexMeasure = (text: string, role: HexTextRole) => number;

export interface HexTextLine {
  text: string;
  role: HexTextRole;
  /** CSS px, y down. */
  dy: number;
  /** Takes the stale ink when its count is not zero. */
  tone?: "stale";
}

/** A single word longer than `maxW` stays whole and fails the fit. */
function wrapWords(text: string, role: HexTextRole, maxW: number, measure: HexMeasure): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (!cur || measure(t, role) <= maxW) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function balancedTwoLines(text: string, role: HexTextRole, measure: HexMeasure): string[] | null {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  let best: string[] | null = null;
  let bestW = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const w = Math.max(measure(a, role), measure(b, role));
    if (w < bestW) {
      bestW = w;
      best = [a, b];
    }
  }
  return best;
}

/** `staleFile` lifts a capability's name to make room for the moved file's name (spec §5). */
export function hexTileLines(
  tile: Pick<HexTile, "kind" | "name">,
  R: number,
  measure: HexMeasure,
  extras: { meta?: string; stale?: string; staleFile?: string | null; strong?: boolean } = {},
): HexTextLine[] {
  if (tile.kind === "capability") {
    const role: HexTextRole = extras.strong ? "capabilityStrong" : "capability";
    const lift = extras.staleFile ? -6 : 0;
    const place = (lines: readonly string[]): HexTextLine[] => {
      const base = lines.length === 1 ? [1] : [-6, 8];
      const out: HexTextLine[] = lines.slice(0, 2).map((text, i) => ({ text, role, dy: base[i]! + lift }));
      if (lines.length > 2) out.push({ text: lines.slice(2).join(" "), role, dy: 22 + lift });
      if (extras.staleFile) out.push({ text: extras.staleFile, role: "mono", dy: 19 });
      return out;
    };
    // Word wrap at 1.45R first; when that spills where the hexagon narrows, the most even
    // two-line split. The fit check decides, never a clip.
    const greedy = place(wrapWords(tile.name, role, 1.45 * R, measure));
    if (hexLineSpills(greedy, R, measure).length === 0) return greedy;
    const even = balancedTwoLines(tile.name, role, measure);
    if (even) {
      const lines = place(even);
      if (hexLineSpills(lines, R, measure).length === 0) return lines;
    }
    return greedy;
  }
  const usual = regionLines(tile, R, measure, extras);
  if (extras.meta || extras.stale || hexLineSpills(usual, R, measure).length === 0) return usual;
  // A bare name too long for its face at a region's own size may still fit at a capability's.
  const smaller = regionLines(tile, R, (text) => measure(text, "capabilityStrong"), extras).map((line) => ({ ...line, role: "capabilityStrong" as const }));
  return hexLineSpills(smaller, R, measure).length === 0 ? smaller : usual;
}

function regionLines(tile: Pick<HexTile, "kind" | "name">, R: number, measure: HexMeasure, extras: { meta?: string; stale?: string }): HexTextLine[] {
  const role = tile.kind === "domain" ? "domain" : "project";
  const lines = wrapWords(tile.name, role, (role === "domain" ? 1.25 : 1.3) * R, measure);
  if (lines.length > 2) return stackedLines(lines, role, extras);
  const two = lines.length > 1;
  const named = (title: readonly number[]): HexTextLine[] => lines.map((text, i) => ({ text, role, dy: title[i]! }));
  if (role === "domain") {
    // Two title lines sit 2 px above the spec's −17/−1 so the counts line lands where the face
    // is wide enough at 1280; with no counts the name centres where the face is widest.
    const bare = !extras.meta && !extras.stale;
    const out = named(bare ? (two ? [-4, 12] : [5]) : two ? [-19, -3] : [-6]);
    const metaY = two ? 13 : 12;
    if (extras.meta) out.push({ text: extras.meta, role: "meta", dy: metaY });
    if (extras.stale) out.push({ text: extras.stale, role: "meta", dy: metaY + 15, tone: "stale" });
    return out;
  }
  const base = two ? (extras.meta ? [-9, 7] : [-3, 13]) : [extras.meta ? -2 : 5];
  const out = named(base);
  if (extras.meta) out.push({ text: extras.meta, role: "meta", dy: base.at(-1)! + 17 });
  return out;
}

const STACKED_LINE_PX = 15;

/** A name of three lines or more and its counts, one line under the other, the whole centred on the face. */
function stackedLines(names: readonly string[], role: "domain" | "project", extras: { meta?: string; stale?: string }): HexTextLine[] {
  const out: HexTextLine[] = names.map((text) => ({ text, role, dy: 0 }));
  if (extras.meta) out.push({ text: extras.meta, role: "meta", dy: 0 });
  if (extras.stale) out.push({ text: extras.stale, role: "meta", dy: 0, tone: "stale" });
  const last = (out.length - 1) * STACKED_LINE_PX;
  const first = (HEX_TYPE[role] * ASCENT - last - HEX_TYPE[role] * DESCENT) / 2;
  return out.map((line, i) => ({ ...line, dy: first + i * STACKED_LINE_PX }));
}

const ASCENT = 0.85;
const DESCENT = 0.22;

/**
 * Half-width at each line's top and bottom edges, `2·(RI − |dy|/√3) − 8` (− 4 for counts).
 * A spill is an error (spec §5).
 */
export function hexLineSpills(lines: readonly HexTextLine[], R: number, measure: HexMeasure): HexTextLine[] {
  const RI = R - hexGutter(R);
  const apothem = (RI * SQRT3) / 2;
  const out: HexTextLine[] = [];
  for (const line of lines) {
    const size = HEX_TYPE[line.role === "capabilityStrong" ? "capability" : line.role];
    const top = line.dy - size * ASCENT;
    const bottom = line.dy + size * DESCENT;
    if (Math.abs(top) > apothem || Math.abs(bottom) > apothem) {
      out.push(line);
      continue;
    }
    // Counts are short numerals the rim cannot clip, so they get the tighter −4.
    const avail = 2 * Math.min(hexHalfWidthAt(RI, top), hexHalfWidthAt(RI, bottom)) - (line.role === "meta" ? 4 : 8);
    if (measure(line.text, line.role) > avail) out.push(line);
  }
  return out;
}

/** Between 44 and 96, or null when some name never fits; the names band starts here. */
export function minNamesRadius(
  layout: HexBoardLayout,
  measure: HexMeasure,
  extrasFor: (tile: HexTile) => Parameters<typeof hexTileLines>[3] = () => ({}),
): number | null {
  for (let R = HEX_BAND_NAMES; R <= HEX_MAX_RADIUS; R += 1) {
    let ok = true;
    for (const t of layout.tiles) {
      if (hexLineSpills(hexTileLines(t, R, measure, extrasFor(t)), R, measure).length > 0) {
        ok = false;
        break;
      }
    }
    if (ok) return R;
  }
  return null;
}

/** The extension carries meaning (spec §5). */
export function middleTruncate(text: string, maxW: number, measure: (t: string) => number): string {
  if (measure(text) <= maxW) return text;
  const chars = [...text];
  for (let keep = chars.length - 1; keep >= 3; keep -= 1) {
    const head = Math.ceil(keep * 0.55);
    const tail = keep - head;
    const t = `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
    if (measure(t) <= maxW) return t;
  }
  return "…";
}
