import type { MeasureText } from "../../dial/dial-shapes";
import type { Box, DialLabels, DialModel, NameSide, Point } from "../../dial/dial-shapes";
import type { GraphLine } from "../attention";
import type { FlatGraphLayout, FlatGraphPaintTokens } from "../flat-graph-shapes";

export type NameRole = "project" | "domain" | "units" | "orphans" | "capability" | "element" | "reach";

/** One run of a line drawn left-aligned at `dx` from the line's anchor; a digit gets its own cell. */
export interface NamePiece { text: string; dx: number }

/** A name in screen pixels relative to its concept's live position; `box` is relative too. */
export interface PlacedName {
  id: string;
  role: NameRole;
  text: string;
  font: string;
  dx: number;
  dy: number;
  align: CanvasTextAlign;
  box: Box;
  /** Set when the line's figures must align as table columns: canvas text has no `tnum`. */
  pieces?: readonly NamePiece[];
  /** A lit name a lit line crosses on every side it may take: it draws on the canvas ground. */
  backed?: boolean;
  /** A name set a row above or below its concept: it draws a hairline back to the mark. */
  leader?: boolean;
  /**
   * Room kept after the name for a count a map lens draws (the workarounds lens): its left edge
   * from the name's anchor, its width and the font its figures take. The name's box covers it.
   */
  tail?: { dx: number; width: number; font: string };
}

/** Which side of its mark a name stands on: right, left, above or below; two names on different sides never overlap. */
export function sideOf(n: PlacedName): number {
  return n.align === "left" ? 0 : n.align === "right" ? 1 : n.dy < 0 ? 2 : 3;
}

export interface NameAdmission {
  step: number;
  names: readonly PlacedName[];
  ids: ReadonlySet<string>;
  /** Which of its candidate sides each capability or element name took, and each title among several projects (`TITLE_SIDES`), so the step above keeps it there. */
  sides: ReadonlyMap<string, number>;
  /** Where each fanned element's name is anchored, in world units; every other name is anchored at its concept. */
  anchors: ReadonlyMap<string, Point>;
  /** An open star's member's other acceptable sides, best first: where its name goes when its side runs under chrome. */
  alternates: ReadonlyMap<string, readonly PlacedName[]>;
  /**
   * A capability's remaining one-line sides without a leader, in its order of tries: an open star's
   * member's those admission ruled out somewhere in its zoom step, any other named capability's those
   * it did not take. The frame takes one only where, as it draws, the side stands inside the free map
   * and clear of the chrome and of every drawn mark and name: for a member left unnamed, or a name
   * whose own side runs under chrome.
   */
  fallbacks: ReadonlyMap<string, readonly PlacedName[]>;
}

export interface NameInput {
  model: DialModel;
  layout: FlatGraphLayout;
  tokens: FlatGraphPaintTokens;
  labels: DialLabels | null;
  measureText: MeasureText;
  fontFamily: string;
  scale: number;
  growth: number;
  elementLabel(id: string): string | null;
  staleByDomain: ReadonlyMap<string, number> | null;
  lit: ReadonlySet<string> | null;
  focusId: string | null;
  /** Whether the focus is selected: a selected capability is named large, with its reach beneath. */
  selected: boolean;
  /** Concepts a lit picture names ahead of the rest; one drops only where its name would print over another concept's. */
  named: ReadonlySet<string>;
  reach: { needs: number; neededBy: number } | null;
  /** The focus's lines; lit names take a side none of them crosses. */
  lines: readonly GraphLine[];
  /**
   * Concepts a map lens counts, with the figures of their count: each is named right after the
   * focus, ahead of every other name, with room after its name for the count. Null without a lens.
   */
  tails?: ReadonlyMap<string, number> | null;
  /** The side each end of a lens's lines keeps its name on, over whatever else stands there. */
  heldSides?: ReadonlyMap<string, NameSide> | null;
  /**
   * Concepts the person asked for, most wanted first (a path's ends, then what lies between): each is
   * named before every other concept, off its mark with a leader where no side beside it is clear.
   */
  asked?: readonly string[] | null;
  /**
   * Concepts an agent just changed, the latest first: at rest each is named before its neighbours, so
   * what was made can be read where it stands, and never over another concept's name.
   */
  fresh?: readonly string[] | null;
  attentionKey: string;
  /** The concept whose opened star `discRadius` grows, so names admitted beside it are kept apart from names at rest. */
  openStarId?: string | null;
  discRadius(id: string): number;
  /** How large marks at rest draw at another zoom step's scale. Given for several projects, whose names are admitted from the closest step outwards. */
  sizesAt?(scale: number): { growth: number; discRadius(id: string): number };
  elementSpacingPx: number;
  /** The line the project carries under its disc while it has one; names keep off its row. */
  hubCaption: string | null;
  /** The least scale the camera reaches: a zoom step that spans past it is held apart only down to it. */
  zoomFloorScale?: number;
}
