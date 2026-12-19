import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { FlowMarksResult } from "../flow-marks";
import type { DialInks } from "../ink";
import type { DialDisclosure } from "./disclosure";
import type {
  Box,
  DialAttention,
  DialChordLight,
  DialEvidenceView,
  DialLabels,
  DialMarks,
  DialModel,
  DialPick,
  DialRowPick,
  DialScene,
  DialTokens,
  MeasureText,
  Point,
} from "../dial-shapes";
import type { BranchBlock, BranchStem } from "../branches/marks";

export interface DialFrameMarks extends DialMarks { blocks?: BranchBlock[]; stems?: BranchStem[] }

export type DialDisclosureInput = Pick<DialDisclosure, "capAlpha" | "elementsAlpha" | "elementAlphaFor" | "orphanAlpha" | "entered" | "resolved" | "endpointSlide">;

export interface DialMarksInput {
  now?: number; reducedMotion?: boolean;
  contextAlphas?: ReadonlyMap<string, number>;
  requiredBranchIds?: ReadonlySet<string>;
  contextInkAlphas?: ReadonlyMap<string, number>;
  model: DialModel;
  scene: DialScene;
  tokens: DialTokens;
  mapTokens: OntologyMapTokens;
  inks: DialInks;
  labels: DialLabels | null;
  evidence: DialEvidenceView | null;
  attention: DialAttention;
  inkAttention: DialAttention;
  previous: DialAttention | null;
  inkMix: number;
  chordPresence: number;
  scale: number;
  zoomRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  freeRect: Box;
  nodeScreen(id: string): Point | null;
  toScreen(x: number, y: number): Point;
  appearOf(id: string): number;
  measureText: MeasureText;
  elementLabel(id: string): string | null;
  focusedNodeId?: string | null;
  hoveredNodeId: string | null;
  agentFocusNodeId: string | null;
  selectionPulse: { nodeId: string; scaleFactor: number; alpha: number } | null;
  hubCount: string | null;
  hubLines?: readonly (string | null)[];
  disclosure: DialDisclosureInput;
}

export interface DialMarksResult {
  drawnCount: number;
  tier: "circuit" | "element";
  alphas: Map<string, number>;
  picks: DialPick[];
  rows: DialRowPick[];
  chords: DialChordLight[];
  flows: FlowMarksResult;
  elementSquares: number;
}

export function emptyDialFrameMarks(): DialFrameMarks {
  return { inks: [], strips: [], discs: [], squares: [], glyphs: [], texts: [], numerals: [], leaders: [] };
}
