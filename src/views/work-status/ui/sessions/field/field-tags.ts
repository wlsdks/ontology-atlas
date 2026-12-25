import type { MonitorSession } from '../../../model/monitor-view';
import { cellsOf, homeOf, LIGHT_RADIUS, lightSize, pointOf, RING_RADIUS, type Box, type FieldGeometry, type Point } from './field-geometry';
import type { Mark } from './field-marks';

const TWICE_HEIGHT = 22;
const TWICE_LABELS_AT_MOST = 14;

/** The line from a dot to the name that stands for it. */
export interface Lead { from: Point; to: Point }

export interface TwiceLabel extends Box {
  key: string;
  name: string;
  owners: readonly MonitorSession[];
  lead: Lead;
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const holds = (home: Box, box: Box) => box.x >= home.x + 3 && box.y >= home.y + 3 && box.x + box.w <= home.x + home.w - 3 && box.y + box.h <= home.y + home.h - 3;
/** A lit dot with its ring, if it has one. */
export interface Light extends Point { radius: number }
const lightOf = (field: FieldGeometry, { dot, twice }: Pick<Mark, 'dot' | 'twice'>): Light => ({ ...pointOf(field, dot), radius: (twice ? RING_RADIUS + 1 : LIGHT_RADIUS) * lightSize(field, dot) });

/** How many of `lights` a box hides, wholly or in part. O(lights). */
export const lightsUnder = (box: Box, lights: readonly Light[]): number =>
  lights.filter(({ x, y, radius }) => x + radius > box.x && x - radius < box.x + box.w && y + radius > box.y && y - radius < box.y + box.h).length;

/** From the rim of a light to the nearest part of its name, which never covers it. */
function leadTo({ x, y, radius }: Light, box: Box): Lead {
  const to = { x: Math.max(box.x + 4, Math.min(box.x + box.w - 4, x)), y: Math.max(box.y + 4, Math.min(box.y + box.h - 4, y)) };
  const share = radius / Math.hypot(to.x - x, to.y - y);
  return { from: { x: x + (to.x - x) * share, y: y + (to.y - y) * share }, to };
}

/** What stands in the field already. */
interface Standing { boxes: Box[]; lights: readonly Light[] }
function placeLabel(home: Box, at: Light, w: number, { boxes, lights }: Standing): Box | null {
  const middle = Math.max(home.x + 4, Math.min(home.x + home.w - w - 4, at.x - w / 2));
  const off = at.radius + 7;
  const up = off + TWICE_HEIGHT;
  const places = [
    [at.x + off, at.y - 11], [at.x - w - off, at.y - 11], [at.x - w / 2, at.y + off], [at.x - w / 2, at.y - up],
    [at.x + 6, at.y + off], [at.x + 6, at.y - up], [at.x - w - 6, at.y + off], [at.x - w - 6, at.y - up],
    [middle, at.y + off], [middle, at.y - up], [middle, at.y + off + 20], [middle, at.y - up - 20],
  ];
  const box = places
    .map(([x, y]) => ({ x: x!, y: y!, w, h: TWICE_HEIGHT }))
    .find(each => holds(home, each) && boxes.every(other => overlap(each, other) === 0) && lightsUnder(each, lights) === 0);
  return box ?? null;
}

export interface PlaceInput {
  field: FieldGeometry;
  /** Marks whose file is named beside its ring when there is room; none while someone waits or over five sessions. */
  twice: readonly Mark[];
  names: readonly Box[];
  /** Every lit dot drawn: no name hides one. */
  lit: readonly Mark[];
  /** The width of one character of the code face at label size, in px. */
  advance: number;
}

/**
 * A name for files changed in two worktrees. Each stays inside its file's folder and hides no light: one with no
 * free side is left out. O(labels x places x lights).
 */
export function placeLabels({ field, twice, names, lit, advance }: PlaceInput): TwiceLabel[] {
  const standing: Standing = { boxes: [...names], lights: lit.map(mark => lightOf(field, mark)) };
  const labels: TwiceLabel[] = [];
  for (const mark of twice.toReversed().slice(0, TWICE_LABELS_AT_MOST)) {
    const { path } = mark.parts[0]!;
    const at = lightOf(field, mark);
    const owners = [...new Map(mark.parts.flatMap(({ session }) => (session ? [[session.key, session] as const] : []))).values()].sort((a, b) => a.number - b.number);
    const name = path.replace(/\/$/, '').split('/').at(-1)!;
    const box = placeLabel(homeOf(field, mark.dot), at, Math.ceil(cellsOf(name) * advance) + 12 + 19 * owners.length, standing);
    if (!box) continue;
    const { x, y, w, h } = box;
    standing.boxes.push({ x: x - 2, y: y - 2, w: w + 4, h: h + 4 });
    labels.push({ ...box, key: path, name, owners, lead: leadTo(at, box) });
  }
  return labels;
}
