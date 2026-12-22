import type { MonitorSession, StepTrailState } from '../../../model/monitor-view';
import { cellsOf, homeOf, LIGHT_RADIUS, lightSize, pointOf, RING_RADIUS, type Box, type FieldGeometry, type Point } from './field-geometry';
import { GLOW_MS } from './field-glow';
import type { Mark } from './field-marks';

/** Names stand for this many sessions, those with the newest act; the others show their number. */
const NAMED_AT_MOST = 5;
const TAG_HEIGHT = 28;
const TILE = 18;
/** Everything of a tag but its name: padding, the number and its gap. */
const TAG_SIDES = 42;
const LEAST_NAME = 12;
const TWICE_HEIGHT = 22;
const TWICE_LABELS_AT_MOST = 14;
/** A name many folders share says little without its folder. */
const SHARED_NAME = /^(README|index|mod|lib|main|page|tests)\./;

/** What a session's tag stands for: the newest file it opened. */
export interface TagTarget {
  session: MonitorSession;
  path: string;
  dot: number;
  atMs: number;
  /** Its step still runs or it was opened within the minute, so the file is named. */
  isCurrent: boolean;
}

export interface Tag extends Box {
  key: string;
  session: MonitorSession;
  path: string;
  /** '' for the number alone. */
  name: string;
  /** `null` for the number alone, which stands beside its dot. */
  lead: Lead | null;
}

/** The line from a dot to the name that stands for it. */
export interface Lead { from: Point; to: Point }

export interface TwiceLabel extends Box {
  key: string;
  name: string;
  owners: readonly MonitorSession[];
  lead: Lead;
}

export interface Placed { tags: Tag[]; labels: TwiceLabel[] }

export function shortName(path: string): string {
  const parts = path.replace(/\/$/, '').split('/');
  const name = parts.at(-1)!;
  return parts.length > 1 && SHARED_NAME.test(name) ? parts.slice(-2).join('/') : name;
}

/** `name` cut in the middle to `cells` of the code face, its end kept longer; '' under 12. */
export function cutName(name: string, cells: number): string {
  if (cellsOf(name) <= cells) return name;
  if (cells < LEAST_NAME) return '';
  const all = [...name];
  let kept = all.length;
  let cut = '';
  do {
    kept -= 1;
    const end = Math.ceil(kept * 0.6);
    cut = `${all.slice(0, kept - end).join('')}…${all.slice(-end).join('')}`;
  } while (cellsOf(cut) > cells);
  return cut;
}

/** The files `session`'s steps have open now, newest first. */
function runningPaths(session: MonitorSession, trail: StepTrailState): string[] {
  return [...trail.hands.values()]
    .filter(hand => hand.pid === session.agent.pid)
    .flatMap(hand => hand.steps.filter(step => step.endedAtMs === null))
    .sort((a, b) => b.startedAtMs - a.startedAtMs)
    .flatMap(step => step.files.map(file => file.path));
}

/** Each session still here with the newest file it opened. A session that ended keeps its lights and no tag. O(marks). */
export function tagTargets(marks: readonly Mark[], sessions: readonly MonitorSession[], trail: StepTrailState, nowMs: number): TagTarget[] {
  return sessions.flatMap(session => {
    if (session.endedAtMs !== null) return [];
    const opened = marks.flatMap(mark => mark.parts.filter(part => part.session?.key === session.key && part.openedAtMs !== null).map(part => ({ dot: mark.dot, path: part.path, atMs: part.openedAtMs! })));
    const running = new Set(runningPaths(session, trail));
    const newest = opened.toSorted((a, b) => Number(running.has(b.path)) - Number(running.has(a.path)) || b.atMs - a.atMs)[0];
    return newest ? [{ session, ...newest, isCurrent: running.has(newest.path) || nowMs - newest.atMs < GLOW_MS }] : [];
  });
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const holds = (home: Box, box: Box) => box.x >= home.x + 3 && box.y >= home.y + 3 && box.x + box.w <= home.x + home.w - 3 && box.y + box.h <= home.y + home.h - 3;
const clampIn = (home: Box, box: Box, edge: number): Box => ({
  ...box,
  x: Math.max(home.x + edge, Math.min(home.x + home.w - box.w - edge, box.x)),
  y: Math.max(home.y + edge, Math.min(home.y + home.h - box.h - edge, box.y)),
});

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
const costOf = (box: Box, { boxes, lights }: Standing) => 3 * boxes.reduce((sum, each) => sum + overlap(box, each), 0) + 100 * lightsUnder(box, lights);

/** The number alone: above or below its dot, at either side, wherever it covers least. */
function placeTile(home: Box, at: Point, standing: Standing): Box {
  const places = [{ x: at.x + 9, y: at.y - 22 }, { x: at.x - 27, y: at.y - 22 }, { x: at.x + 9, y: at.y + 4 }, { x: at.x - 27, y: at.y + 4 }];
  const scored = places.map((place, index) => {
    const box = clampIn(home, { ...place, w: TILE, h: TILE }, 3);
    return { box, cost: costOf(box, standing) + index };
  });
  return scored.reduce((best, each) => (each.cost < best.cost ? each : best)).box;
}

const TAG_DROPS = [-14, 12, -40, 24, -52, 38, -66];

/** The named tag right of its dot, left of it, or over it, inside its folder and off every light; `null` when no side is free. */
function placeNamed(home: Box, at: Point, w: number, standing: Standing): Box | null {
  const middle = clampIn(home, { x: at.x - w / 2, y: 0, w, h: TAG_HEIGHT }, 4).x;
  const places = TAG_DROPS.flatMap((drop, row) =>
    [at.x + 15, at.x - 15 - w, middle].map((x, side) => ({ box: { x, y: at.y + drop, w, h: TAG_HEIGHT }, order: 8 * row + 3 * side, isOverItsDot: side === 2 && row === 0 })),
  );
  const free = places
    .filter(({ box, isOverItsDot }) => !isOverItsDot && holds(home, box) && lightsUnder(box, standing.lights) === 0)
    .map(({ box, order }) => ({ box, cost: costOf(box, standing) + order }));
  return free.length === 0 ? null : free.reduce((best, each) => (each.cost < best.cost ? each : best)).box;
}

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
  targets: readonly TagTarget[];
  /** Marks whose file is named beside its ring when there is room; none while someone waits or over five sessions. */
  twice: readonly Mark[];
  names: readonly Box[];
  /** Every lit dot drawn: no name hides one. */
  lit: readonly Mark[];
  /** The width of one character of the code face at body and at label size, in px. */
  advance: { body: number; label: number };
}

/**
 * A tag for each session's newest file, and a name for files changed in two worktrees. Every one
 * stays inside its file's folder and hides no light: a name with no free side is left out, and of a
 * session its number stays. O(tags x places x lights).
 */
export function placeTags({ field, targets, twice, names, lit, advance }: PlaceInput): Placed {
  const standing: Standing = { boxes: [...names], lights: lit.map(mark => lightOf(field, mark)) };
  const keepFree = ({ x, y, w, h }: Box, by: number) => standing.boxes.push({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });
  const wanted = targets.filter(target => target.isCurrent && target.session.agent.ask === null).toSorted((a, b) => b.atMs - a.atMs).slice(0, NAMED_AT_MOST);
  const tags: Tag[] = [];
  const add = (target: TagTarget, box: Box, name: string, lead: Lead | null) => {
    keepFree(box, 4);
    tags.push({ ...box, key: `${target.session.key}:${target.path}`, session: target.session, path: target.path, name, lead });
  };
  for (const target of wanted) {
    const [home, at] = [homeOf(field, target.dot), lightOf(field, { dot: target.dot, twice: false })];
    const name = cutName(shortName(target.path), Math.floor((home.w - 8 - TAG_SIDES) / advance.body));
    const box = name ? placeNamed(home, at, Math.ceil(cellsOf(name) * advance.body) + TAG_SIDES, standing) : null;
    if (box) add(target, box, name, leadTo(at, box));
  }
  const isNamed = new Set(tags.map(tag => tag.session.key));
  for (const target of targets) {
    if (!isNamed.has(target.session.key)) add(target, placeTile(homeOf(field, target.dot), pointOf(field, target.dot), standing), '', null);
  }
  const namedPaths = new Set(tags.filter(tag => tag.name).map(tag => tag.path));
  const labels: TwiceLabel[] = [];
  for (const mark of twice.filter(each => !namedPaths.has(each.parts[0]!.path)).toReversed().slice(0, TWICE_LABELS_AT_MOST)) {
    const { path } = mark.parts[0]!;
    const at = lightOf(field, mark);
    const owners = [...new Map(mark.parts.flatMap(part => (part.uncommitted && part.session ? [[part.session.key, part.session] as const] : []))).values()].sort((a, b) => a.number - b.number);
    const name = path.replace(/\/$/, '').split('/').at(-1)!;
    const box = placeLabel(homeOf(field, mark.dot), at, Math.ceil(cellsOf(name) * advance.label) + 12 + 19 * owners.length, standing);
    if (!box) continue;
    keepFree(box, 2);
    labels.push({ ...box, key: path, name, owners, lead: leadTo(at, box) });
  }
  return { tags, labels };
}
