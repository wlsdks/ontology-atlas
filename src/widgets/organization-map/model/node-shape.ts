import type { OrganizationMapDocumentType } from './organization-map-input';

/**
 * A node's drawn outline and size, read by both the painter and the hit test, so a press lands
 * exactly on what is drawn. World units throughout.
 *
 * The seven types fall into three families a person can name by outline alone: who (unit, role)
 * a rounded square, as an org chart boxes its seats; what is done and with what (work, system) a
 * disc; what was decided, promised or wanted (decision, commitment, goal) a diamond, as a flow
 * chart draws a decision. The glyph inside still names the type.
 *
 * A node's size says how many lines meet it, in steps that double: under two lines, two or three,
 * four to seven, eight or more. Each step is `stepRatio` wider than the one below.
 */

export interface NodeSizeTokens {
  radius: number;
  stepRatio: number;
}

export type NodeFamily = 'who' | 'what' | 'intent';
export type NodeOutline = 'square' | 'disc' | 'diamond';

const FAMILY: Record<OrganizationMapDocumentType, NodeFamily> = {
  unit: 'who',
  role: 'who',
  work: 'what',
  system: 'what',
  decision: 'intent',
  commitment: 'intent',
  goal: 'intent',
};

const OUTLINE: Record<NodeFamily, NodeOutline> = { who: 'square', what: 'disc', intent: 'diamond' };

/** A square's half side and corner, as shares of its radius: the square's area stays near the disc's. */
export const UNIT_HALF_SIDE_RATIO = 0.88;
export const UNIT_CORNER_RATIO = 0.32;
/** A diamond's half diagonal as a share of its radius: its area, 2·d², stays near the disc's π·r². */
const DIAMOND_HALF_DIAGONAL_RATIO = 1.25;
/** A diamond's corner, as a share of its half side (the square it is, turned a quarter). */
const DIAMOND_CORNER_SHARE = 0.28;

/** The highest size step: eight or more lines. */
export const SIZE_STEPS = 3;

export function nodeFamily(type: OrganizationMapDocumentType): NodeFamily {
  return FAMILY[type] ?? 'who';
}

export function nodeOutline(type: OrganizationMapDocumentType): NodeOutline {
  return OUTLINE[nodeFamily(type)];
}

/** 0 for a document fewer than two lines meet, then one step per doubling, up to `SIZE_STEPS`. */
export function sizeStep(degree: number): number {
  if (!(degree >= 2)) return 0;
  return Math.min(SIZE_STEPS, Math.floor(Math.log2(degree)));
}

export function nodeRadius(degree: number, tokens: NodeSizeTokens): number {
  return tokens.radius * tokens.stepRatio ** sizeStep(degree);
}

/** The diamond as a square turned a quarter: its half side and corner. */
export function diamondGeometry(radius: number): { half: number; corner: number } {
  const half = (radius * DIAMOND_HALF_DIAGONAL_RATIO) / Math.SQRT2;
  return { half, corner: half * DIAMOND_CORNER_SHARE };
}

/** How far the outline reaches from the centre along either axis. */
export function outlineExtent(outline: NodeOutline, radius: number): number {
  if (outline === 'square') return radius * UNIT_HALF_SIDE_RATIO;
  if (outline === 'disc') return radius;
  // A rounded corner pulls the tip in from √2·half to √2·(half − corner) + corner.
  const { half, corner } = diamondGeometry(radius);
  return Math.SQRT2 * (half - corner) + corner;
}

function roundedSquareContains(half: number, corner: number, dx: number, dy: number): boolean {
  const qx = Math.abs(dx) - (half - corner);
  const qy = Math.abs(dy) - (half - corner);
  if (qx > corner || qy > corner) return false;
  if (qx <= 0 || qy <= 0) return true;
  return qx * qx + qy * qy <= corner * corner;
}

/** Whether the point `(dx, dy)` from the node's centre lies inside its outline. O(1). */
export function nodeContains(type: OrganizationMapDocumentType, radius: number, dx: number, dy: number): boolean {
  const outline = nodeOutline(type);
  if (outline === 'disc') return dx * dx + dy * dy <= radius * radius;
  if (outline === 'square') return roundedSquareContains(radius * UNIT_HALF_SIDE_RATIO, radius * UNIT_CORNER_RATIO, dx, dy);
  const { half, corner } = diamondGeometry(radius);
  return roundedSquareContains(half, corner, (dx + dy) / Math.SQRT2, (dy - dx) / Math.SQRT2);
}

/** A title's ink and weight: a unit anchors the picture, a document in the top size step is next, the rest are quiet. */
export type TitleStep = 'anchor' | 'hub' | 'quiet';

export function titleStep(type: OrganizationMapDocumentType, degree: number): TitleStep {
  if (type === 'unit') return 'anchor';
  return sizeStep(degree) === SIZE_STEPS ? 'hub' : 'quiet';
}
