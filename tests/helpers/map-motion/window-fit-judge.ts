import type { Box, DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";
import { overlaps } from "./selection-frame-judge";

/**
 * Whether the Flat map fits the window it is drawn in, read from one still frame: no name cut by the
 * free map's edge, under a panel or over another name, and no capability left a bare dot beside
 * ground where its name would stand. Pure: each rule answers what broke it.
 */

type Text = DialProbe["texts"][number];
type Disc = DialProbe["discs"][number];
export interface NamePlaces {
  /** Between a disc's rim and the name beside it, and the pad round a name's glyphs, in px. */
  gap: number;
  pad: number;
  width: (text: string, font: string) => number;
}

/** Rounding of a box edge to canvas pixels. */
const EDGE_PX = 0.5;
/** Ground this much wider than the name on every side is free whatever rounding or zoom step the map weighed it at, in px. */
const CLEAR_AIR_PX = 8;
/** A star too crowded for its discs names this many and lets the rest stand as dots (`flat-graph/names/admit.ts`). */
const FOLDED_STAR_NAMES = 2;
/** A text fainter than this belongs to what the selection has sunk. */
const FADED_BELOW = 0.5;

const inset = (b: Box, by: number): Box => ({ minX: b.minX + by, maxX: b.maxX - by, minY: b.minY + by, maxY: b.maxY - by });
const inside = (b: Box, of: Box, by = 0) => b.minX >= of.minX - by && b.maxX <= of.maxX + by && b.minY >= of.minY - by && b.maxY <= of.maxY + by;
const reaches = (d: Disc, b: Box) => Math.hypot(Math.max(b.minX - d.x, 0, d.x - b.maxX), Math.max(b.minY - d.y, 0, d.y - b.maxY)) < d.r;
const say = (t: Text) => `${t.role} "${t.text}"`;

/** The places a name `w` by `h` may stand in round a disc: beside it, under and over it, and half a row up or down beside it. */
function placesRound(d: Disc, w: number, h: number, gap: number): Box[] {
  const x = d.r + gap;
  const at = (minX: number, middleY: number): Box => ({ minX, maxX: minX + w, minY: middleY - h / 2, maxY: middleY + h / 2 });
  const beside = (dy: number) => [at(d.x + x, d.y + dy), at(d.x - x - w, d.y + dy)];
  return [...beside(0), at(d.x - w / 2, d.y + x + h / 2), at(d.x - w / 2, d.y - x - h / 2), ...beside(-h / 2), ...beside(h / 2)];
}

/** The capabilities at rest drawn as bare dots although a place round them is clear of every name, disc and edge, well inside the picture. */
export function bareBesideFreeGround(dial: DialProbe, titles: ReadonlyMap<string, string>, { gap, pad, width }: NamePlaces): string[] {
  const like = dial.texts.find((t) => t.role === "capability");
  if (!like) return [];
  const px = Number(/([\d.]+)px/.exec(like.font)![1]);
  const named = new Set(dial.texts.map((t) => t.id));
  const discs = new Map(dial.discs.map((d) => [d.id, d]));
  const drawn = [...dial.texts.map((t) => t.box), ...dial.discs.map((d) => ({ minX: d.x - d.r, maxX: d.x + d.r, minY: d.y - d.r, maxY: d.y + d.r }))];
  // The overview is fitted round what it draws, so a name past that edge would widen it.
  const picture: Box = { minX: Math.min(...drawn.map((b) => b.minX)), maxX: Math.max(...drawn.map((b) => b.maxX)), minY: Math.min(...drawn.map((b) => b.minY)), maxY: Math.max(...drawn.map((b) => b.maxY)) };
  return dial.clusters.flatMap(({ domainId, capabilityIds }) => {
    const bare = capabilityIds.filter((id) => !named.has(id));
    if (capabilityIds.length - bare.length === FOLDED_STAR_NAMES) return [];
    return bare.filter((id) => {
      const disc = discs.get(id)!;
      return placesRound(disc, width(titles.get(id)!, like.font) + pad * 2, px + pad * 2, gap - pad).some((place) => {
        const ground = inset(place, -CLEAR_AIR_PX);
        return inside(place, picture) && inside(ground, dial.freeRect) && !dial.texts.some((t) => overlaps(t.box, ground)) && !dial.discs.some((d) => d.id !== id && reaches(d, ground));
      });
    }).map((id) => `"${titles.get(id)}" of ${domainId} is a bare dot beside free ground`);
  });
}

/** The texts of `dial` whose glyphs leave the free map, stand under what covers it, or stand on another concept's lit text: one drawn on its backing may hide a faded title. */
export function cutOrCovered(dial: DialProbe, texts: readonly Text[], covers: readonly { what: string; box: Box }[], pad: number): string[] {
  const glyphs = (t: Text) => inset(t.box, pad);
  return texts.flatMap((t) => [
    ...(inside(glyphs(t), dial.freeRect, EDGE_PX) ? [] : [`${say(t)} leaves the free map`]),
    ...covers.filter((c) => overlaps(glyphs(t), c.box)).map((c) => `${say(t)} under ${c.what}`),
    ...dial.texts.filter((o) => o.id !== t.id && !(t.backed && o.alpha < FADED_BELOW) && overlaps(glyphs(t), glyphs(o))).map((o) => `${say(t)} on ${say(o)}`),
  ]);
}
