import type { Box, Point } from "../../../../dial/dial-shapes";
import type { ArcPath } from "../../../../flat-graph/marks";
import { onMark, rankTagBox, rankTagSpots, standTag, type LensDisc } from "../rank-tag";
import { boxAt, numberFits, pointOn, type Concession, type LineScene, type Placed } from "./line-scene";
import { NUMBER_ON_DISC_FROM_PX, NUMBER_SHARES, NUMBERS_APART_PX } from "./line-values";

/** Where a line's number was given its place: at a share of the line's visible part, or so far from the centre of the disc it leaves. */
export type NumberPlace = { at: "line"; share: number } | { at: "disc"; offset?: Point };

const VISIBLE_SAMPLES = 40;

/** A line's number gives up the other lines before a dim name or disc, and both last. */
const CONCESSIONS: readonly Concession[] = [
  { overLine: false, overDim: false }, { overLine: true, overDim: false }, { overLine: false, overDim: true }, { overLine: true, overDim: true },
];
const LAST_CONCESSION = CONCESSIONS.at(-1)!;

/** The first and last share of the line inside the free map, or null when none of it is. */
export function visiblePart(path: ArcPath, free: Box): { from: number; to: number } | null {
  let from: number | null = null;
  let to = 0;
  for (let k = 0; k <= VISIBLE_SAMPLES; k += 1) {
    const { x, y } = pointOn(path, k / VISIBLE_SAMPLES);
    if (x <= free.minX || x >= free.maxX || y <= free.minY || y >= free.maxY) continue;
    from ??= k / VISIBLE_SAMPLES;
    to = k / VISIBLE_SAMPLES;
  }
  return from === null ? null : { from, to };
}

/**
 * The number's box on its line: where `held` put it while that place breaks no rule, else the first
 * share that is free with the least given up. Null when the line has no room for it. O(shares × scene).
 */
export function numberOnLine(path: ArcPath, held: NumberPlace | null, scene: LineScene, placed: Placed): { box: Box; place: NumberPlace } | null {
  const visible = visiblePart(path, scene.free);
  if (visible === null) return null;
  const boxOf = (share: number) => boxAt(pointOn(path, visible.from + (visible.to - visible.from) * share), scene.half);
  if (held?.at === "line") {
    const box = boxOf(held.share);
    if (numberFits(box, scene, placed, LAST_CONCESSION)) return { box, place: held };
  }
  for (const concession of CONCESSIONS) for (const share of NUMBER_SHARES) {
    const box = boxOf(share);
    if (numberFits(box, scene, placed, concession)) return { box, place: { at: "line", share } };
  }
  return null;
}

/**
 * A number beside its disc: clear of everything, else over dim names and discs, else on the disc
 * itself. Null for a disc off the free map.
 */
export function numberBesideDisc(disc: LensDisc, scene: LineScene, placed: Placed, gapPx: number): Box | null {
  const name = scene.names.find(({ id }) => id === disc.id)?.box ?? null;
  const spots = rankTagSpots(leanOf(disc, name), disc.r + gapPx + scene.half);
  const clear = standTag({
    disc, spots, half: scene.half, name, tags: [...placed.numbers, ...placed.heads],
    free: scene.free, obstacles: scene.obstacles,
    occupied: { labels: scene.names.map(({ id, box }) => ({ ...box, nodeId: id })), discs: scene.discs() },
  });
  const beside = spots.map((spot) => rankTagBox(spot, scene.half, disc.x, disc.y));
  if (clear === null || beside.some(({ minX, minY }) => minX === clear.minX && minY === clear.minY)) return clear;
  return beside.find((box) => numberFits(box, scene, placed, LAST_CONCESSION, disc.id)) ?? clear;
}

/** The number of a line whose two ends share one disc: at the centre of a disc that shows round it, else beside it. */
export function numberOnDisc(disc: LensDisc, scene: LineScene, placed: Placed, gapPx: number): Box | null {
  if (disc.r < NUMBER_ON_DISC_FROM_PX) return numberBesideDisc(disc, scene, placed, gapPx);
  if (disc.x < scene.free.minX || disc.x > scene.free.maxX || disc.y < scene.free.minY || disc.y > scene.free.maxY) return null;
  const name = scene.names.find(({ id }) => id === disc.id)?.box ?? null;
  return onMark(disc, rankTagSpots(leanOf(disc, name), 1)[0]!, scene.half, [...placed.numbers, ...placed.heads], NUMBERS_APART_PX);
}

function leanOf(disc: LensDisc, name: Box | null): { x: number; y: number } | null {
  return name && { x: (name.minX + name.maxX) / 2 - disc.x, y: (name.minY + name.maxY) / 2 - disc.y };
}
