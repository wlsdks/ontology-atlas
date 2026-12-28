import { tokenStand, tokenTurn } from "../tokens/token-stand";
import type { FlatGraphInks, FlatGraphLayoutTokens, FlatGraphPaintTokens, FlatGraphTokens } from "./flat-graph-shapes";

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const LAYOUT_KEYS: readonly (keyof FlatGraphLayoutTokens)[] = [
  "capSpacing", "domainClearance", "clusterGap", "hubClearance", "aspect", "elementPitch", "elementHole", "orphanPitch",
  "flowWeight", "anchorWeight", "anchorReach", "domainIterations", "capabilityIterations", "relaxRounds", "titleDropPx", "titleHalfPx",
  "projectChannelPx", "projectBlockAirPx", "projectHeldPx",
];

const PAINT_KEYS: readonly (keyof FlatGraphPaintTokens)[] = [
  "projectDiscPx", "projectCorePx", "projectGlowPx", "domainDiscPx", "domainCorePx", "domainGlowPx", "domainRimPx",
  "capDiscMinPx", "capDiscGainPx", "capDiscMaxPx", "capCoreInsetPx", "capCoreMinPx", "capRimPx", "capGlowPx", "elementDotPx",
  "growthMax", "shrinkMin", "glowAlpha", "coreAlpha", "linkDomainAlpha", "linkListedAlpha", "linkCapAlpha", "linkElementAlpha", "linkCapWidthPx",
  "linkElementWidthPx", "fanSpokeAlpha", "fanSpokeMaxPx", "lightAlpha", "lightReach", "arcTrimPx", "restBudget", "restLineAlpha", "sinkInk", "nameSinkInk", "ownerTitleInk",
  "dotSpacingFromPx", "dotSpacingFullPx", "elementNameSpacingPx", "zoomStepsPerOctave", "projectNamePx", "projectNameAirPx", "domainNamePx",
  "captionPx", "capNamePx", "elementNamePx", "nameGapPx", "captionGapPx", "nameHaloPx", "domainNameHaloPx", "namePadPx",
  "restHue", "selectedDiscPx", "selectedRingGapPx", "selectedRingPx", "selectedNamePx", "selectedTitleGapPx", "frameMarginPx", "selectedDiscGapPx", "selectZoomMaxRatio", "pickMinPx", "hoverGrowPx", "domainApartMaxPx", "openFill", "capOpenMaxPx", "elementOpenMaxPx", "markPxPerMs", "backingRadiusPx", "backingPadXPx", "backingPadYPx", "backingAlpha", "backingFeatherPx", "nameLeaderAlpha", "lineBow", "lineAlpha", "lineTaperPx",
  "lineTaperGainPx", "lineTaperMaxPx", "lineFadePx", "lineHairPx", "lineDotPx", "lineDotGapPx", "lineDoubleGapPx",
  "impactNear", "impactMid", "impactFar",
];

/** CSS custom property names, derived from the keys so a renamed key and its token move together. */
export const FLAT_GRAPH_LAYOUT_VARS = LAYOUT_KEYS.map((key) => ({ key, cssVar: `--map-graph-${kebab(key)}` }));
export const FLAT_GRAPH_PAINT_VARS = PAINT_KEYS.map((key) => ({ key, cssVar: `--map-graph-${kebab(key)}` }));
/** Spelled out: Tailwind emits an `@theme` variable only when a scanned source names it. */
const INK_VARS: readonly { key: keyof FlatGraphInks; cssVar: string }[] = [
  { key: "project", cssVar: "--map-graph-project" },
  { key: "discFill", cssVar: "--map-graph-disc-fill" },
  { key: "arc", cssVar: "--map-graph-arc" },
  { key: "reach", cssVar: "--map-graph-reach" },
  { key: "nameStrong", cssVar: "--map-graph-name-strong" },
  { key: "name", cssVar: "--map-graph-name" },
  { key: "halo", cssVar: "--map-graph-halo" },
  { key: "warning", cssVar: "--color-status-warning" },
];


export function resolveFlatGraphTokens(get: (cssVar: string) => string): FlatGraphTokens {
  const missing: string[] = [];
  const numbers = <K extends string>(specs: readonly { key: K; cssVar: string }[]) => {
    const out = {} as Record<K, number>;
    for (const { key, cssVar } of specs) {
      const raw = get(cssVar).trim();
      const value = Number(raw);
      if (!raw || !Number.isFinite(value)) missing.push(cssVar);
      out[key] = value;
    }
    return out;
  };
  const layout = numbers(FLAT_GRAPH_LAYOUT_VARS) as FlatGraphLayoutTokens;
  const paint = numbers(FLAT_GRAPH_PAINT_VARS) as FlatGraphPaintTokens;
  const inks = {} as FlatGraphInks;
  for (const { key, cssVar } of INK_VARS) {
    const ink = get(cssVar).trim();
    if (!ink) missing.push(cssVar);
    inks[key] = ink;
  }
  if (missing.length > 0) throw new Error(`Flat graph token drift: missing/empty ${missing.join(", ")}`);
  return { layout, paint, inks };
}

let cached: { doc: Document; turn: number; tokens: FlatGraphTokens } | null = null;

export function readFlatGraphTokens(): FlatGraphTokens {
  if (cached && cached.doc === document && cached.turn === tokenTurn()) return cached.tokens;
  const style = getComputedStyle(tokenStand());
  const tokens = resolveFlatGraphTokens((v) => style.getPropertyValue(v));
  cached = { doc: document, turn: tokenTurn(), tokens };
  return tokens;
}
