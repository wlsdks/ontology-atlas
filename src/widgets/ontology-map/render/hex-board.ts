import { BOARD_ARRIVAL } from "../board/board-scene";
import type { HexBand } from "../model/board/face/hex-bands";
import { HEX_TYPE, type HexMeasure, type HexTextRole } from "../model/board/face/hex-tile-text";
import type { TileTrust } from "../model/board/trust-board";
import { productFontFamily } from "./labels";

export type HexEvidenceState = "current" | "stale" | "unknown";

/*
 * Names are measured in the face the page ships (self-hosted Pretendard), not the platform
 * font, so the names band (`minNamesRadius`) is the same on macOS, Linux and Windows. The system
 * stack covers frames before the webfont arrives; the board re-measures then (`useHexFontsReady`).
 */
const SYSTEM_FAMILY = "-apple-system, 'SF Pro Text', 'Apple SD Gothic Neo', sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, monospace";

function fontsFor(family: string): Record<HexTextRole, string> {
  return {
    capability: `510 ${HEX_TYPE.capability}px ${family}`,
    capabilityStrong: `650 ${HEX_TYPE.capability}px ${family}`,
    domain: `650 ${HEX_TYPE.domain}px ${family}`,
    meta: `400 ${HEX_TYPE.meta}px ${family}`,
    project: `650 ${HEX_TYPE.project}px ${family}`,
    mono: `400 ${HEX_TYPE.mono}px ${MONO}`,
    plate: `650 ${HEX_TYPE.plate}px ${family}`,
    plateMeta: `510 ${HEX_TYPE.plateMeta}px ${family}`,
  };
}

let resolvedFonts: Record<HexTextRole, string> | null = null;

/**
 * Fonts per text role, on the product's weight ramp (510 signature, 560 emphasis, 650 strong),
 * in the family the map's names use (`productFontFamily`).
 */
export function hexFonts(): Record<HexTextRole, string> {
  if (resolvedFonts) return resolvedFonts;
  const product = productFontFamily();
  if (!product) return fontsFor(SYSTEM_FAMILY);
  resolvedFonts = fontsFor(`${product}, ${SYSTEM_FAMILY}`);
  return resolvedFonts;
}

/** A route to draw, in unit space, already searched by `model/board/routes/hex-routes.ts`. */
export interface HexDrawRoute {
  points: readonly { x: number; y: number }[];
  targetId: string;
  sourceId: string;
  role: "need" | "use" | "need-inside";
  /** The route stops short of its target: the free map had no way through, so it runs as far as it can and ends in an arrow pointing at it. */
  stub?: boolean;
}

export interface HexDrawState {
  width: number;
  height: number;
  /** Cell circumradius in CSS px. */
  R: number;
  /** Screen = offset + unit × R. */
  ox: number;
  oy: number;
  band: HexBand;
  selectedId: string | null;
  hoverId: string | null;
  /** Keyboard focus, drawn like a hover ring when it is not the selection. */
  focusId: string | null;
  /** Nodes kept at full strength while something is focused; null = nothing dimmed. */
  lit: ReadonlySet<string> | null;
  /** Stale-only mode: the non-lit rest recedes further (spec: 16%). */
  staleOnly: boolean;
  /** Region whose plate is outlined (a domain title was chosen). */
  focusRegion: string | null;
  /** 0 → nothing dimmed, 1 → the rest fully receded. */
  dimT: number;
  /** Capability → whether its code still matches its description; an absent capability was not compared. */
  trust: ReadonlyMap<string, TileTrust>;
  /** The changed capabilities to check first, each with its number from 1. */
  checkFirst: ReadonlyMap<string, number>;
  /** Capability → the moved file's name, shown under the name in stale-only mode. */
  staleFiles: ReadonlyMap<string, string>;
  /** Stale capabilities per domain; null when evidence is not measured. */
  staleByDomain: ReadonlyMap<string, number> | null;
  /** Domain title lines (the counts line and the stale line) and the project's count line. */
  domainMeta: ReadonlyMap<string, { meta: string; stale: string | null }>;
  projectMeta: string | null;
  /** What a region's nameplate says beside its name in the far band: its capabilities or, when some are to review, how many of them. */
  plateFacts: ReadonlyMap<string, { capabilities: string; toReview: string | null }>;
  routes: readonly HexDrawRoute[];
  /** Arrival: ms since the board first drew, or null when it has fully arrived. */
  arrivalMs: number | null;
  reducedMotion: boolean;
  /** Stale-only light sweep: 0..1 progress, or null. */
  sweep: number | null;
  measure: HexMeasure;
  /** Where a region's name stands uncovered, left to right; absent is the whole canvas. */
  inView?: { left: number; right: number };
}

export interface HexFrameStats {
  band: HexBand;
  R: number;
  tiles: number;
  names: number;
  /** Tiles whose name was held back because it did not fit (should be 0 in the names band). */
  spills: number;
  routes: number;
  /** "Check first" numbers drawn. */
  checkFirst: number;
  plates: number;
  dimT: number;
  focus: string | null;
  offset: [number, number];
  arrived: boolean;
  arrivalMs: number | null;
}

/** Screen boxes of every drawn text, for the mirror list and the overlap checks. */
export interface HexTextBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function hexArrivalDuration(maxRing: number, reduced: boolean): number {
  if (reduced) return 0;
  return maxRing * BOARD_ARRIVAL.ringStaggerMs + BOARD_ARRIVAL.tileMs + BOARD_ARRIVAL.routesMs;
}
