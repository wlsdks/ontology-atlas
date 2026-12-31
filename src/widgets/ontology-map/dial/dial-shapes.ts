import type { MapAnswered, MapStatedRelation } from "@/shared/lib/open-vault/view-layout/map-model-client";
import type { ArrivalMotion } from "../flat-graph/arrival/arrival-motion";
import type { ArcPath } from "../flat-graph/marks";
import type { AgentMotion } from "../flat-graph/agent/agent-motion";
import type { NeuralImpact } from "../model/dome-view/neural/impact-spread";

export type DialKind = "project" | "domain" | "capability" | "element";
export type DialEvidence = "current" | "stale" | "unknown";
export interface Point { x: number; y: number;
}
/** Where a name stands beside, under or over its mark. */
export type NameSide = "right" | "left" | "below" | "above";
export interface Box { minX: number; minY: number; maxX: number; maxY: number;
}
export type MeasureText = (text: string, font: string) => number;
export interface Pad { left: number; right: number; top: number; bottom: number;
}
export interface DialLabels { units(capabilities: number, elements: number): string; stale(count: number): string; orphans(count: number): string; more(count: number): string; moreMembers?(count: number): string; lessMembers?(count: number): string; connectionCount?(count: number): string; reading(read: number, total: number): string; settling(): string; linksShown(shown: number, total: number): string;
  noDomain?(count: number): string; reachNeeds?(count: number): string; reachNeededBy?(count: number): string; reachNone?(): string;
  /** Said only where a folder holds several projects: what a project's mark is, that one holds no domain, and that a domain is in none. */
  project?(): string; noDomains?(): string; noProject?(): string;
}
export interface DialTokens {
  pitch: number;
  orphanPitch: number;
  flowRestBase: number;
  flowFocusBase: number;
  flowFocusGain: number;
  flowFocusMax: number;
  flowTaper: number;
  flowSplitPx: number;
  flowHeadBasePx: number;
  flowHeadGain: number;
  flowTrimStartPx: number;
  flowTrimEndPx: number;
  numeralHaloPx: number;
  numeralGapPx: number;
  chordArrival: number;
  stubGapDeg: number;
  stubMinPx: number;
  stubMaxPx: number;
  discMinPx: number;
  discGlyphPx: number;
  chipMinPx: number;
  chipMaxPx: number;
  hubMinPx: number;
  hubMaxPx: number;
  nameMaxPx: number;
  ledgerRowPx: number;
  ledgerGapPx: number;
  attendedNameInk: string;
  fillDomain: string;
  fillCapability: string;
  strokeDomain: string;
  strokeCapability: string;
  strokeElement: string;
  spiralC: number;
  spiralK0: number;
  capOnFrom: number;
  capOnFull: number;
  elementsAfterCapFrom: number;
  elementsAfterCapFull: number;
  elementOnFrom: number;
  elementOnFull: number;
  resolve: number;
  resolveBudget: number;
  capName: number;
  elementName: number;
  reachCap: number;
  reachElement: number;
  restLinksMin: number;
  restLinksMax: number;
  restLinksPerEnd: number;
  perEndCap: number;
  perEndCapEnds: number;
  stubFreeShare: number;
  labelScale: number;
}

export interface DialDomain { id: string; label: string; capabilityIds: string[]; directElementIds: string[];
  /** What it holds through any number of steps, the domains inside it included: the numbers every screen states. */
  capabilityCount: number; elementCount: number;
}
export interface DialCapability { id: string; label: string; domainId: string; elementIds: string[]; needsAcross: number; usedAcross: number;
}
export interface DialCapabilityDependency { from: string; to: string; fromDomain: string; toDomain: string;
}
/** The relations between two domains, `a` before `b` by id. */
export interface DomainFlow {
  key: string; a: string; b: string;
  /** `depends_on` relations from `a`'s concepts to `b`'s, and back. */
  ab: number; ba: number; total: number;
  /** Only `related_to` joins them. */
  relatesOnly: boolean;
}
/** One project the map draws, and the domains that stand round it. */
export interface DialProject { id: string; label: string; domainIds: readonly string[];
  /** The domains it lists and another project holds. */
  listedIds: readonly string[];
}
/** What the map draws of a folder, as Rust made it (`map-model`), with the names its nodes have. */
export interface DialModel {
  /** The graph it was made of, which a layout of it is asked with. */
  about: MapAnswered;
  /** The concepts drawn of that graph; `null` for every one. */
  only: readonly string[] | null;
  /** The domains round the circle. */
  order: readonly string[];
  /** The lines each domain draws when opened: each joined pair of capabilities once. */
  ownLinks: ReadonlyMap<string, number>;
  /** The folder's project; of several, the fullest as the folder was opened, by id where two hold as many. */
  projectId: string | null; projectLabel: string;
  /** Every project, the fullest first. One alone holds every domain; of several, a domain may be in none. */
  projects: readonly DialProject[];
  /** The project each domain is in, where there are several. */
  projectOf: ReadonlyMap<string, string>;
  /** Of several projects the first holds at least two thirds, so no line from project to domain rests. */
  firstLeads: boolean;
  domains: DialDomain[]; domainById: ReadonlyMap<string, DialDomain>; capabilityById: ReadonlyMap<string, DialCapability>;
  domainOf: ReadonlyMap<string, string | null>; capabilityOf: ReadonlyMap<string, string>;
  flows: DomainFlow[];
  capabilityDependencies: DialCapabilityDependency[]; capabilityRelates: { a: string; b: string;
    }[]; orphanIds: string[];
  /** The relations each concept states itself: the detail panel's connections. */
  conceptRelations: readonly MapStatedRelation[];
  dependents: ReadonlyMap<string, number>;
}
export interface DialEvidenceView { measured: boolean; stateOf(id: string): DialEvidence; staleByDomain: ReadonlyMap<string, number>;
}
export interface DialAttention { key: string; domainId: string | null; capabilityId: string | null; needsCaps: ReadonlySet<string>; usedByCaps: ReadonlySet<string>; relatesCaps: ReadonlySet<string>; partnerDomains: ReadonlySet<string>; selected: boolean;
}

export interface DialItem { id: string; direct: boolean; x: number; y: number; elementIds: string[]; elementPitch: number;
}
export interface DialCluster { branchPair?: number; branchCorridorX?: number; branchSide?: -1 | 1; domainId: string; step: number; angle: number; chip: Point; footprint: number; items: DialItem[];
}
export interface DialScene { graph?: import("../flat-graph/flat-graph-shapes").FlatGraphLayout; branches?: boolean;
  /** How many of a branch's members stand beside their domain before the rest are asked for; a branch always says it. */
  branchPreviewRows?: number; order: string[]; clusters: DialCluster[]; clusterByDomain: ReadonlyMap<string, DialCluster>; itemById: ReadonlyMap<string, DialItem>; orphans: { ids: string[]; centre: Point; pitch: number; radius: number;
    }; extent: Box; positions: ReadonlyMap<string, Point>; medianElementPitch: number;
}
export interface DialWorld {
    model: DialModel;
    scene: DialScene;
    overviewPadPx: Pad;
    /** What a map that shows all it holds covers with its names, in world units (`named-extent.ts`); absent, its concepts alone. */
    namedExtent?: Box;
    /** The labels the graph's names were built with, for camera code that must make room for them. */
    labels?: DialLabels | null;
}
/** What an open branch's names are measured with. */
export interface BranchDialInput { labels: DialLabels | null; tokens: DialTokens; measureText: MeasureText }
export interface DialWorldInput extends BranchDialInput { graph: import("../flat-graph/flat-graph-shapes").FlatGraphTokens; graphAreaPx?: { width: number; height: number } | null;
  /** Whose remembered places may pin the layout (`flat-graph/scene.ts`); `null` while the map is not told its folder. */
  folder: string | null;
  /** The domains laid out afresh, their members with them; every other shown place is held. */
  settling?: ReadonlySet<string>;
  /** Where the names on the open map stand, by concept, in world units. */
  shownNames?: ReadonlyMap<string, Box>;
  /** The layout this map already waits for; absent for a world no save can overtake. */
  runningLayout?: import("../flat-graph/running-layout").RunningLayout | null;
}

export interface StripMark { flowKey: string; role: "chord" | "stub" | "relates"; ink: number; ax: number; ay: number; cx: number; cy: number; bx: number; by: number; w0: number; w1: number; gapT0: number; gapT1: number; dashed: boolean; headEnd: boolean; headSize: number;
}
interface DiscMark { id: string; x: number; y: number; r: number; fill: number; rim: number; dashed: boolean; lineWidth: number;
}
interface SquareMark { id: string | null; x: number; y: number; half: number; fill: number; rim: number;
}
export interface GlyphMark { selectionInk?: string; id: string; kind: DialKind; x: number; y: number; r: number; egoState: "center" | "neighbor" | "dim" | "normal"; fill: string | null; stroke: string | null; hovered: boolean; agentFocus: boolean; selectionPulse: { scaleFactor: number; alpha: number;
    } | null;
    count: string | null;
    stalePip: boolean;
  /** Drawn past its resting radius: an opened star or a selection grew it. */
  grown?: boolean;
}
type TextRole = "project" | "domain" | "units" | "capability" | "stub" | "ledger" | "more" | "orphans" | "element" | "status";
export interface TextMark { id: string | null; role: TextRole; text: string; lines?: readonly string[]; lineHeight?: number; x: number; y: number; align: CanvasTextAlign; font: string; ink: number; box: Box; parts: { text: string; ink: number;
    }[] | null;
  /** Drawn on the canvas ground because a lit line runs under it. */
  backed?: boolean;
  /** The share of its full ink the name is drawn with, where the painter tracks it. */
  alpha?: number;
  /** The share of its ink a name keeps beside the marks and names that crowd it: 1 when none does. */
  room?: number;
  /** No longer admitted: painted only while its ink runs out. */
  fading?: boolean;
  /** Which side of its mark the name stands on, where one name may fade out on one side and in on another. */
  side?: number;
}
interface NumeralMark { flowKey: string; text: string; x: number; y: number; ink: number; halo: boolean; font: string; box: Box; parts?: { text: string; ink: number }[] | null; alpha?: number;
}
interface LeaderMark { id: string; x0: number; y0: number; x1: number; y1: number; ink: number;
}
export interface DialMarks { inks: string[]; strips: StripMark[]; discs: DiscMark[]; squares: SquareMark[]; glyphs: GlyphMark[]; texts: TextMark[]; numerals: NumeralMark[]; leaders: LeaderMark[];
}
export interface DialPick { id: string; x: number; y: number; r: number;
  /** A disc that owns every point inside it, ahead of any name or element dot drawn over it. */
  solid?: boolean;
  /** How far from its centre a pointer on no drawn mark still picks it, when that is wider than `r` plus the slack. */
  reachPx?: number;
}
export interface DialRowAction { type: "branch-members"; domainId: string; direction: "more" | "less" }
export interface DialRowPick {
    action?: DialRowAction;
    id: string;
    box: Box;
}
export interface DialChordLight { key: string; sourceDomain: string; targetDomain: string; a: Point; c: Point; b: Point; widthPx: number; chipRadiusPx: number; arrivalBloom?: boolean;
}
export interface DialLightFrame { attentionKey: string; focused: boolean; inkMix: number; chords: DialChordLight[];
}
export interface DialOwnershipInput {
    graphScene?: boolean;
    hasDial: boolean; realmActive: boolean; edgeSelected: boolean; edgePreviewed: boolean; trailLensOpen: boolean; spotlightActive: boolean; pathLensActive: boolean; impactLensActive: boolean; focusedIsElement: boolean; focusedRelationsCaptioned: boolean; brushedIsElement: boolean;
}
export interface DialFrameInput {
  requiredBranchIds?: ReadonlySet<string>;
  /** A drawn path's concepts, its two ends first: Flat names them before every other. */
  askedIds?: readonly string[] | null;
  contextInkAlphas?: ReadonlyMap<string, number>;
  contextAlphas?: ReadonlyMap<string, number>; deferPaint?: boolean;
  /**
   * A map lens's share of each concept's ink (the workarounds lens): 1 for a concept it counts, less
   * for one it dims; `lensDim` is the share of every mark that belongs to no concept, such as the
   * resting lines and the domains' light. Omitted when no lens is open.
   */
  lensInk?: (id: string) => number; lensDim?: number;
  /**
   * The concepts the lens counts, with their count's figures: their names are placed first with room
   * for the count, and never sink below `lensNameInk`, so a counted place always says what it is.
   */
  lensTails?: ReadonlyMap<string, number>; lensNameInk?: number;
  /** The side of its mark each end of a lens's lines keeps its name on. The same map while none moves, so the names are not placed again. */
  lensNameSides?: ReadonlyMap<string, NameSide>;
  /** The lens's lines as they run with nothing pointed at: a title no line could go round gives way, or it would cut one line into two. */
  lensLinePaths?: readonly ArcPath[];
  /** The lens's rank tags as the last frame drew them: a name the selection does not light gives way to one. */
  lensTagBoxes?: readonly Box[];
  ctx: CanvasRenderingContext2D; dial: DialWorld; worldKey: object;
  nodeScreen(id: string): Point | null; nodeAt?(id: string): Point | undefined; toScreen(x: number, y: number): Point; scale: number; zoomRatio: number;
  viewportWidth: number; viewportHeight: number; freeRect: Box;
  /** Canvas boxes of the chrome over the map (panels, key, tool row) that no name is drawn under. */
  nameObstacles?: readonly Box[];
  mapTokens: import("../tokens/read-map-tokens").OntologyMapTokens; dialTokens: DialTokens; labels: DialLabels | null; evidence: ReadonlyMap<string, DialEvidence> | null;
  hoveredNodeId: string | null; focusedNodeId: string | null; agentFocusNodeId: string | null;
  /** What the selection's change reaches, from the person's selection alone; Flat lights it while `focusedNodeId` is its focus. */
  selectionImpact?: NeuralImpact | null;
  /** The relations that impact walks, `source>target` (`impactWalkedRelations`): the only ones Flat draws as its hop lines. */
  impactWalked?: ReadonlySet<string>;
  selectionPulse: { nodeId: string; scaleFactor: number; alpha: number;
    } | null; appearOf(id: string): number; elementLabel(id: string): string | null;
  now: number; reducedMotion: boolean; domainAppear: number;
  /** The agents' marks and their clocks; only Flat draws them. */
  agent?: AgentMotion | null;
  /** What the last saves brought to the open map; only Flat draws it. */
  arrival?: ArrivalMotion | null;
}
export interface DialFrameResult {
  branchScene?: DialScene; branchMembersAnimating?: boolean;
  contextOnly?: boolean;
  drawnCount: number; tier: "circuit" | "element"; alphas: ReadonlyMap<string, number>; picks: DialPick[]; rows: DialRowPick[];
  labelBoxes: { nodeId: string; text: string; minX: number; minY: number; maxX: number; maxY: number;
    }[];
  light: DialLightFrame; inkMix: number; marks: DialMarks;
  /** The selection's impact the frame lit: its focus and how many concepts lie at each distance. */
  impact?: { focusId: string; countAt: readonly number[] } | null;
}
export interface DialProbe {
  /** The frame time the last drawn frame stepped its marks to: a sampler pairs what it reads with this, not its own frame's time. */
  drawnAt: number;
  owns: boolean; zoomRatio: number; tier: "circuit" | "element"; inkMix: number; domainAppear: number; freeRect: Box;
  /** The selection's impact the last Flat frame lit, `countAt[d - 1]` concepts at distance d; null with none lit. */
  impact: { focusId: string; countAt: number[] } | null;
  flows: { key: string; a: string; b: string; ab: number; ba: number; total: number; relatesOnly: boolean; drawn: boolean; widthPx: number; numeral: string | null;
    }[];
  clusters: { domainId: string; step: number; chip: Point; capabilityIds: string[];
    }[];
  disclosure: { capAlpha: number; elementsAlpha: number; enteredDomain: string | null; resolved: boolean;
    };
    budget: {
        shown: number;
        total: number;
        perEndCap: number;
    };
    stubs: {
        flowKey: string;
        text: string;
        box: Box;
    }[];
    placement: {
        state: "reading" | "provisional" | "settled";
        held: number;
    };
  texts: { id: string | null; role: TextRole; text: string; box: Box; font: string; backed: boolean;
    /** The share of full ink drawn, and the share crowding left it (1 when nothing crowds it). */
    alpha: number; room: number;
    /** Which side of its mark the name stands on; 0 where names keep one place. */
    side: number;
    }[];
  /** Names no longer admitted that the frame still paints while their ink runs out, shaped as `texts`. */
  fadingTexts: DialProbe["texts"];
  glyphs: (DialPick & { grown: boolean })[];
  blocks: { id: string; box: Box; alpha: number }[];
    numerals: {
        flowKey: string;
        text: string;
        box: Box;
        font: string;
    }[];
    discs: (DialPick & {
        ink: string;
        dashed: boolean;
    })[]; squares: number; strips: { flowKey: string; role: StripMark["role"]; ink: string;
      /** The strip's quadratic: start, control and end in canvas pixels. */
      ax: number; ay: number; cx: number; cy: number; bx: number; by: number;
      widthPx: number;
    }[];
    crossings: number;
    namesCrossed: number;
    textOverlaps: number;
}
