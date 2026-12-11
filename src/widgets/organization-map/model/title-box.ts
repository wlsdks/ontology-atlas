import { nodeRadius, type NodeSizeTokens } from './node-shape';
import type { MapPoint, OrganizationMapDocument, OrganizationMapTitleSide } from './organization-map-input';

/**
 * The room the layout kept for each mark and title (`src-tauri/crates/organization-documents/src/organization_map.rs`: `mark_reach`,
 * `title_size`; `map-layout`'s `title_bounds`), in world units. The painter draws a title in this box
 * and the lines are routed clear of it, so what the layout kept clear stays clear. A number here
 * changes only with its twin in Rust.
 */

/** How far the widest outline reaches past its radius, the pad around every mark, and the past-due ring. */
const OUTLINE_REACH = 1.15;
const MARK_PAD = 2;
const PAST_DUE_RING = 4.5;
/** From a mark's reach to its title beside it, and to a hub's block under it. */
const TITLE_GAP = 5;
const BLOCK_GAP = 8;
/** One line of a title beside a mark, or of a hub's caption. */
export const TITLE_LINE = 16;
/** A member's title, and a top-level and a child hub's title, in world units at camera scale 1. */
export const MEMBER_TITLE_SIZE = 11;
export const TOP_HUB_TITLE_SIZE = 21;
export const CHILD_HUB_TITLE_SIZE = 15;
/** Between a hub's title and its caption line. */
export const HUB_TITLE_GAP = 3;
/** The least width of a hub's block: a caption line about as wide as "Documents 15 · Differ 2 · Past due 1". */
export const CAPTION_WIDTH = 160;
/** The widest a member's and a hub's title is kept; a wider one is cut where drawn. */
export const TITLE_WIDTH_CAP = 160;
export const HUB_TITLE_WIDTH_CAP = 320;
/** A title's box reaches this far past its words on each side (the layout's padding, split). */
export const TITLE_PAD = 2;

export interface HubSizeTokens extends NodeSizeTokens {
  /** The least radius of a top-level unit's mark, and of a child unit's. */
  hubRadiusTop?: number;
  hubRadiusChild?: number;
}

export interface WorldBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A unit with no parent of the folder: its family's hub. */
export function isTopUnit(document: OrganizationMapDocument): boolean {
  return document.type === 'unit' && !document.unit?.parent;
}

/** A mark's radius: by its lines, and a hub's at least its unit's size. */
export function markRadius(document: OrganizationMapDocument, tokens: HubSizeTokens): number {
  const radius = nodeRadius(document.degree, tokens);
  if (document.type !== 'unit') return radius;
  return Math.max(radius, (isTopUnit(document) ? tokens.hubRadiusTop : tokens.hubRadiusChild) ?? 0);
}

/** How far the layout kept a mark clear from its centre: its outline's widest reach, a pad and its past-due ring. */
export function markReach(document: OrganizationMapDocument, radius: number): number {
  return radius * OUTLINE_REACH + MARK_PAD + (document.pastDue ? PAST_DUE_RING : 0);
}

/** A hub's title size in world units; a member's otherwise. */
export function titleSize(document: OrganizationMapDocument): number {
  if (document.type !== 'unit') return MEMBER_TITLE_SIZE;
  return isTopUnit(document) ? TOP_HUB_TITLE_SIZE : CHILD_HUB_TITLE_SIZE;
}

/** The side the layout kept a title's room on: a unit's under its mark, any other beside it. */
export function titleSideOf(document: OrganizationMapDocument): OrganizationMapTitleSide {
  if (document.type === 'unit') return 'below';
  return document.titleSide === 'left' ? 'left' : document.titleSide === 'below' ? 'below' : 'right';
}

/**
 * The box a title of `width` by `height` takes beside or under a mark of `reach` at `at`, as the
 * layout's `title_bounds` gives it: beside, `TITLE_GAP` out and centred on the mark's line; under,
 * `BLOCK_GAP` down and centred on its column. Written into `into`, so a frame allocates nothing.
 */
export function titleBox(at: MapPoint, reach: number, width: number, height: number, side: OrganizationMapTitleSide, into: WorldBox): WorldBox {
  if (side === 'right') {
    into.left = at.x + reach + TITLE_GAP;
    into.right = into.left + width;
    into.top = at.y - height / 2;
    into.bottom = at.y + height / 2;
  } else if (side === 'left') {
    into.right = at.x - reach - TITLE_GAP;
    into.left = into.right - width;
    into.top = at.y - height / 2;
    into.bottom = at.y + height / 2;
  } else {
    into.left = at.x - width / 2;
    into.right = at.x + width / 2;
    into.top = at.y + reach + BLOCK_GAP;
    into.bottom = into.top + height;
  }
  return into;
}

/** A hub's block height: its title over one caption line. */
export function hubBlockHeight(document: OrganizationMapDocument): number {
  return titleSize(document) + HUB_TITLE_GAP + TITLE_LINE;
}
