import type { DialTokens, DialWorld } from "../../../dial/dial-shapes";
import { isProject, resolveDialAttention } from "../../../dial/dial-model";

export type DialBearing = { dial?: DialWorld | null;
};

const DIAL_OVERVIEW_SCALE_FLOOR = 0.01;

/** What a fit adds round bounds that hold the names already: nothing. */
export const NAMED_EXTENT_FIT = { padPx: { left: 0, right: 0, top: 0, bottom: 0 }, scaleFloor: DIAL_OVERVIEW_SCALE_FLOOR, labelBottomAllowance: 0 };

export function dialOverviewFit(world: DialBearing): { padPx: DialWorld["overviewPadPx"]; scaleFloor: number; labelBottomAllowance?: number;
} | undefined {
  if (world.dial?.namedExtent) return NAMED_EXTENT_FIT;
  return world.dial ? { padPx: world.dial.overviewPadPx, scaleFloor: DIAL_OVERVIEW_SCALE_FLOOR, ...(world.dial.scene.branches ? { labelBottomAllowance: 0 } : {}) } : undefined;
}

export interface DialFocusFrame {
  ids: ReadonlySet<string>;
  nameScale: number;
}

export function dialFocusFrame(world: DialBearing, focusId: string, tokens: Pick<DialTokens, "pitch" | "capName">): DialFocusFrame | undefined {
  const model = world.dial?.model;
  if (!model) return undefined;
  if (!model.capabilityById.has(focusId)) {
    if (isProject(model, focusId) || model.domainById.has(focusId) || !model.domainOf.has(focusId) || !world.dial?.scene.positions.has(focusId)) return undefined;
    return { ids: new Set([focusId]), nameScale: tokens.capName / tokens.pitch };
  }
  const a = resolveDialAttention(model, null, focusId);
  return { ids: new Set([focusId, ...a.needsCaps, ...a.usedByCaps, ...a.relatesCaps]), nameScale: tokens.capName / tokens.pitch };
}
