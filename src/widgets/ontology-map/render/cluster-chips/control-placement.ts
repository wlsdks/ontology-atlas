/**
 * What a chip or bar says, which form a parent takes, and where it sits on screen. Draw,
 * hit-testing and label reservation all read these, so none of this touches a canvas.
 */

import { EGO_NEIGHBOR_LIMIT } from "../../model/visibility/focus-state";
import { estimateCanvasTextWidth } from "./text-width";

/** Chip base height (px, screen space — multiplied by `clusterChipScale`). */
export const CLUSTER_CHIP_HEIGHT = 28;
/** Approximate mono advance width (px) — deterministic so hit and draw agree. */
const CHIP_CHAR_WIDTH = 7.8;
/** Leading zone before the composite `＋N` (px) — tightens the pill, seats the `＋`. */
const CHIP_GLYPH_WIDTH = 14;
const CHIP_PAD_X = 9;

export interface ClusterChipRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Follows the camera within a narrow band so the chip stays legible; hit and draw share it. */
export function clusterChipScale(cameraScale: number): number {
  if (!Number.isFinite(cameraScale)) return 1;
  return Math.min(1.5, Math.max(0.85, cameraScale));
}

/** What the pill says: how many wait behind it. */
export function clusterChipLabel(count: number): string {
  return `+${count}`;
}

/** Bar base height (px, screen space). */
export const CLUSTER_BAR_HEIGHT = 24;
/** Clearance lifting the bar **above** the parent's radius (screen px, zoom-invariant). */
const BAR_NODE_LIFT = 12;
export const BAR_FONT_SIZE = 12;
const BAR_PAD_X = 10;

export interface ClusterBarLabels {
  /** The bare verb: the node already engraves the count (`clusterBarLabel`), unlike the toolbar's "expand all". */
  expand: string;
  /** How many this press opens. Contains a `{count}` placeholder. */
  expandCount: string;
  collapse: string;
}

/** Fallback when the caller passes no labels; seeing it means the wiring is broken (a contract test guards that). */
const FALLBACK_CLUSTER_BAR_LABELS: ClusterBarLabels = {
  expand: "Expand",
  expandCount: "Expand {count}",
  collapse: "Collapse",
};

/**
 * The bar's label: one function for draw, hit-test and label reservation. The number is spoken
 * only when it is information: "Expand all" when the press opens everything left, "Expand N"
 * when only some.
 */
export function clusterBarLabel(input: {
  expanded: boolean;
  count: number;
  labels?: ClusterBarLabels;
}): string {
  const labels = input.labels ?? FALLBACK_CLUSTER_BAR_LABELS;
  if (input.expanded) return labels.collapse;
  return input.count <= EGO_NEIGHBOR_LIMIT
    ? labels.expand
    : labels.expandCount.replace("{count}", String(EGO_NEIGHBOR_LIMIT));
}

/** Directly above the parent's head; one source for draw, hit-test and occupancy so click coordinates cannot drift. */
export function clusterBarRect(
  parentScreenX: number,
  parentScreenY: number,
  nodeScreenRadius: number,
  label: string,
  scale: number = 1,
): ClusterChipRect {
  const w = (estimateCanvasTextWidth(label, BAR_FONT_SIZE) + BAR_PAD_X * 2) * scale;
  const h = CLUSTER_BAR_HEIGHT * scale;
  const bottom = parentScreenY - nodeScreenRadius - BAR_NODE_LIFT;
  return { x: parentScreenX - w / 2, y: bottom - h, w, h };
}

export type ClusterControlForm = "pill" | "bar" | "none";

/**
 * The form to draw; draw, hit-testing and label reservation all read it, or a button is visible but
 * not pressable. The bar stands above the selected node only: a collapsed parent's count is already
 * engraved on the node, so a permanent control would repeat the fact. A batch-reveal `+N more` chip
 * has a synthetic parent id and no node to dock to (`dockable: false`), so it floats as a pill.
 */
export function clusterControlForm({ focused, dockable }: { focused: boolean; dockable: boolean }): ClusterControlForm {
  if (!focused) return "none";
  return dockable ? "bar" : "pill";
}

/*
 * A selected node has this control and the DOM orbit button, so they take different bearings: bar north,
 * orbit button east (swept by `expand-control.contract.test.ts`, radii 7-40).
 */
const ORBIT_BUTTON_CLEARANCE = 14;
/** Orbit button diameter (px) — the DOM side's `h-7 w-7`. The contract test measures from this. */
const ORBIT_BUTTON_SIZE = 28;

/** Same formula as the DOM placement (`use-topology-loop.ts`); written twice, one side moves alone and the overlap returns. */
export function orbitButtonRect(
  parentScreenX: number,
  parentScreenY: number,
  nodeScreenRadius: number,
): ClusterChipRect {
  const cx = parentScreenX + nodeScreenRadius + ORBIT_BUTTON_CLEARANCE;
  return {
    x: cx - ORBIT_BUTTON_SIZE / 2,
    y: parentScreenY - ORBIT_BUTTON_SIZE / 2,
    w: ORBIT_BUTTON_SIZE,
    h: ORBIT_BUTTON_SIZE,
  };
}

/** The chip rectangle from its anchor (chip centre, screen coordinates), shared by draw and hit. */
export function clusterChipRect(
  screenX: number,
  screenY: number,
  label: string,
  scale: number = 1,
): ClusterChipRect {
  const textW = label.length * CHIP_CHAR_WIDTH;
  const w = (CHIP_GLYPH_WIDTH + textW + CHIP_PAD_X * 2) * scale;
  const h = CLUSTER_CHIP_HEIGHT * scale;
  return { x: screenX - w / 2, y: screenY - h / 2, w, h };
}

/**
 * `greedyPlaceLabels` reserves the control's rectangle, so this takes the same branches as
 * `drawClusterChip`. Edit both together (`cluster-chips.test.ts`), or labels dodge empty space or
 * overlap chips.
 */
export function clusterChipOccupancyRect(input: ClusterChipDrawInput): ClusterChipRect | null {
  const scale = input.scale ?? 1;
  const form = clusterControlForm({ focused: input.focused, dockable: input.parent !== undefined });
  if (form === "none") return null;
  if (input.parent === undefined) return clusterChipRect(input.screenX, input.screenY, clusterChipLabel(input.count), scale);
  // While its parent opens or closes the bar reserves nothing at the start of the ramp.
  const shown = input.revealT === undefined ? 1 : input.expanded ? input.revealT : 1 - input.revealT;
  if (shown < 0.01) return null;
  const { screenX, screenY, screenRadius } = input.parent;
  return clusterBarRect(screenX, screenY, screenRadius, clusterBarLabel(input), scale);
}

export interface ClusterChipDrawInput {
  screenX: number;
  screenY: number;
  count: number;
  expanded: boolean;
  hovered: boolean;
  /** Hover easing 0..1 for colour interpolation only (~150 ms ramp, snaps under reduced motion); omitted falls back to `hovered`. */
  hoverT?: number;
  /** How far the parent has opened, 0..1; omitted means it is at rest. */
  revealT?: number;
  scale?: number;
  /** The node the control belongs to, where the map draws one, with its base screen radius. */
  parent?: { screenX: number; screenY: number; screenRadius: number };
  /** Is this parent the selected node, or the chip one that stands for no node. */
  focused: boolean;
  /** Bar wording, translated by the caller. */
  labels?: ClusterBarLabels;
}
