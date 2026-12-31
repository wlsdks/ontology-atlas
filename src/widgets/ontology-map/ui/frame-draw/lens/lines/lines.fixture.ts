import type { Box } from "../../../../dial/dial-shapes";
import type { LensDisc } from "../rank-tag";
import type { LineScene, Placed, SceneName } from "./line-scene";
import type { EndStand } from "./plan-lines";

export const FREE: Box = { minX: 0, minY: 0, maxX: 1400, maxY: 800 };
export const HALF = 7.475;

export const disc = (id: string, x: number, y: number, r = 7): EndStand => ({ id, x, y, r, restR: r });
export const name = (id: string, box: Box, isLit: boolean): SceneName => ({ id, box, isLit });

/** The free map with these discs lit and nothing else on it but what `more` names. */
export function sceneOf(lit: readonly LensDisc[], more: { names?: SceneName[]; dim?: LensDisc[]; domains?: string[]; obstacles?: Box[]; free?: Box } = {}): LineScene {
  const discs = [...lit, ...(more.dim ?? [])];
  return { free: more.free ?? FREE, obstacles: more.obstacles, names: more.names ?? [], litDiscs: lit, discs: () => discs, domainIds: () => new Set(more.domains), domainDiscs: () => discs.filter(({ id }) => more.domains?.includes(id)), half: HALF };
}

/** Nothing placed before. */
export const NOTHING: Placed = { numbers: [], heads: [], lines: [] };
