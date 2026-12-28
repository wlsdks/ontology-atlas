import type { Box, Point } from "../dial/dial-shapes";

export interface FlatGraphLayoutTokens {
  capSpacing: number;
  domainClearance: number;
  clusterGap: number;
  hubClearance: number;
  aspect: number;
  elementPitch: number;
  elementHole: number;
  orphanPitch: number;
  flowWeight: number;
  anchorWeight: number;
  anchorReach: number;
  domainIterations: number;
  capabilityIterations: number;
  relaxRounds: number;
  titleDropPx: number;
  titleHalfPx: number;
  /** The empty strip between two projects, at most a tenth of the free map's width. */
  projectChannelPx: number;
  /** The air between two small projects that stand together. */
  projectBlockAirPx: number;
  /** The least distance from a small project's mark to its domains' marks. */
  projectHeldPx: number;
}

export interface FlatGraphPaintTokens {
  projectDiscPx: number;
  projectCorePx: number;
  projectGlowPx: number;
  domainDiscPx: number;
  domainCorePx: number;
  domainGlowPx: number;
  domainRimPx: number;
  capDiscMinPx: number;
  capDiscGainPx: number;
  capDiscMaxPx: number;
  capCoreInsetPx: number;
  capCoreMinPx: number;
  capRimPx: number;
  capGlowPx: number;
  elementDotPx: number;
  growthMax: number;
  shrinkMin: number;
  glowAlpha: number;
  coreAlpha: number;
  linkDomainAlpha: number;
  /** The line from a project to a domain it lists and another project holds. */
  linkListedAlpha: number;
  linkCapAlpha: number;
  linkElementAlpha: number;
  linkCapWidthPx: number;
  linkElementWidthPx: number;
  fanSpokeAlpha: number;
  fanSpokeMaxPx: number;
  lightAlpha: number;
  lightReach: number;
  arcTrimPx: number;
  restBudget: number;
  restLineAlpha: number;
  sinkInk: number;
  /** Ink a name keeps outside the lit set: none on the map page, where the selection leads alone. */
  nameSinkInk: number;
  /** Ink a domain's title keeps while a concept of its own is selected or lit. */
  ownerTitleInk: number;
  dotSpacingFromPx: number;
  dotSpacingFullPx: number;
  elementNameSpacingPx: number;
  zoomStepsPerOctave: number;
  projectNamePx: number;
  /** Air a project's name keeps from a domain's name above it, where the folder holds several projects. */
  projectNameAirPx: number;
  domainNamePx: number;
  captionPx: number;
  capNamePx: number;
  elementNamePx: number;
  nameGapPx: number;
  captionGapPx: number;
  nameHaloPx: number;
  domainNameHaloPx: number;
  namePadPx: number;
  /** Share of a mark's hue at rest; the lit set paints at full hue. */
  restHue: number;
  selectedDiscPx: number;
  selectedRingGapPx: number;
  selectedRingPx: number;
  selectedNamePx: number;
  /** Air between the selected name block and a domain's name. */
  selectedTitleGapPx: number;
  /** Clearance a selection's framing keeps from every edge of the free map, the detail panel included. */
  frameMarginPx: number;
  /** Least air between a selection's ring and its domain disc that a selection's framing zooms in for. */
  selectedDiscGapPx: number;
  /** The most a capability or element selection's framing zooms in, as a multiple of the zoom the reader clicked at. */
  selectZoomMaxRatio: number;
  /** The least radius the pointer picks a mark within, whatever its drawn size. */
  pickMinPx: number;
  /** How much larger the mark under the pointer draws, so a small one shows it is the mark a press takes. */
  hoverGrowPx: number;
  /** The most screen distance a domain selection zooms in to put between its two closest member capabilities. */
  domainApartMaxPx: number;
  /** An opened star's marks grow into this share of the room to their nearest neighbour, up to the open maxima. */
  openFill: number;
  capOpenMaxPx: number;
  elementOpenMaxPx: number;
  /** The fastest a mark's drawn radius moves toward the radius its frame asks for, in px per ms; reduced motion jumps. */
  markPxPerMs: number;
  /** A backed name's backing: corner radius, padding around the glyphs, the ground's alpha in it, and the blur its edge fades over. */
  backingRadiusPx: number;
  backingPadXPx: number;
  backingPadYPx: number;
  backingAlpha: number;
  backingFeatherPx: number;
  /** A leader's share of its name's ink: the hairline tying a name set off its row back to its mark. */
  nameLeaderAlpha: number;
  lineBow: number;
  lineAlpha: number;
  lineTaperPx: number;
  /** A taper standing for several relations widens this much per relation past the first, up to the max. */
  lineTaperGainPx: number;
  lineTaperMaxPx: number;
  /** Screen length over which a domain line's end outside its member star fades in from transparent. */
  lineFadePx: number;
  lineHairPx: number;
  lineDotPx: number;
  lineDotGapPx: number;
  lineDoubleGapPx: number;
  /**
   * A selection's impact by distance: the share of the way from the sink ink to full a dependant at
   * 2, 3 and beyond lifts, and the strength of the "needed by" line its hop draws.
   */
  impactNear: number;
  impactMid: number;
  impactFar: number;
}

export interface FlatGraphInks {
  project: string;
  discFill: string;
  arc: string;
  /** The lines from the concepts that need the selection. */
  reach: string;
  nameStrong: string;
  name: string;
  halo: string;
  warning: string;
}

export interface FlatGraphTokens {
  layout: FlatGraphLayoutTokens;
  paint: FlatGraphPaintTokens;
  inks: FlatGraphInks;
}

export interface FlatGraphItem {
  id: string;
  domainId: string;
  direct: boolean;
  elementIds: readonly string[];
}

export interface FlatGraphCluster {
  domainId: string;
  centre: Point;
  footprint: number;
  items: readonly FlatGraphItem[];
}

export interface FlatGraphLayout {
  positions: ReadonlyMap<string, Point>;
  itemAt: ReadonlyMap<string, Point>;
  clusters: readonly FlatGraphCluster[];
  clusterByDomain: ReadonlyMap<string, FlatGraphCluster>;
  orphanIds: readonly string[];
  extent: Box;
  /** The domains without room for what is new in them, to settle once (`flatGraphPins`). */
  crowded?: readonly string[];
  /** The captions rest: the full title blocks outgrew the area, or their name rows alone showed a clearly larger picture. */
  compactTitles: boolean;
}

/** A domain's name and caption block under its disc, in screen px about the domain's centre. */
export interface FlatGraphTitle {
  halfWidthPx: number;
  topPx: number;
  bottomPx: number;
}

/**
 * Where the overview shows the graph: the screen area the fit fills, each domain's title block,
 * the largest capability disc and the hub's own block, so the layout keeps members off all of them at that scale.
 */
export interface FlatGraphFrame {
  areaPx: { width: number; height: number } | null;
  titles: ReadonlyMap<string, FlatGraphTitle>;
  /** Each domain's name row alone: what the layout keeps clear when the full blocks outgrow the area. */
  compactTitles?: ReadonlyMap<string, FlatGraphTitle>;
  capDiscPx: number;
  /** The radius the project's name and caption lines take around the hub, which no cluster enters. */
  hubPx: number;
}

export interface FlatGraphMemory {
  /** The font family the titles were measured in; a layout fitted to one face never pins another. */
  face: string;
  positions: ReadonlyMap<string, Point>;
  /** Where concepts that have left the map since the folder was opened last stood, the latest left last. */
  gone: ReadonlyMap<string, Point>;
  compactTitles: boolean;
  signatureByDomain: ReadonlyMap<string, string>;
  /** The project each domain was in, none left out. */
  projectByDomain: ReadonlyMap<string, string>;
  /** The domains that came in no project and are in none yet, each with the projects that had domains on the map when it came: the save of such a project's list may still follow. */
  awaitingProject: ReadonlyMap<string, ReadonlySet<string>>;
  /** The folder's projects, the one the map took as its main one, and whether that one led the others. */
  projects: ReadonlySet<string>;
  mainProjectId: string | null;
  firstLeads: boolean;
  /** The items each domain held, which keep their places while they stay in it, and the elements of each. */
  itemsByDomain: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
}

export interface FlatGraphPins {
  positions: ReadonlyMap<string, Point>;
  /** Whether the remembered picture rested its captions; a pinned rebuild keeps that choice. */
  compactTitles: boolean;
  seeds: ReadonlyMap<string, Point>;
}

/** The title scales a picture was fitted at, in the area it was fitted to. */
export interface FittedScales {
  worldPerPx: number;
  memberWorldPerPx: number;
  areaWidthPx: number | undefined;
  areaHeightPx: number | undefined;
}

export interface FittedLayout extends FlatGraphLayout {
  fittedAt?: FittedScales;
}

/** Pins whose `fittedAt` is set cover every domain, so the rebuild places once at those scales. */
export interface RememberedPins extends FlatGraphPins {
  /** Where the names of its concepts stand on the map, in world units. */
  names?: readonly Box[];
  fittedAt?: FittedScales | null;
}

/** The item holding a domain's elements outside any capability. */
export function directItemId(domainId: string): string {
  return `${domainId}::direct`;
}
