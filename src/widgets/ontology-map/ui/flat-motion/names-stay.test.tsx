import { afterEach, describe, expect, it, vi } from "vitest";

import { MOUSE_60, wheelTrace } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";
import type { Box } from "../../dial/dial-shapes";
import { eachDrawnExitTag } from "../../flat-graph/frame";

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Dial = ReturnType<SimulatedMap["dial"]>;
type Disc = Dial["discs"][number];
/** A name's rows from its concept's mark, which they hold at every zoom: the chosen concept's count line is one. */
interface Standing { side: number; rows: Box[] }

/** Names are admitted for a whole zoom step, so a mark or a name counts wherever the step before or after this frame draws it. */
const NEAR_ZOOMS = [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25];
/** The air a name keeps from a disc not its own (`SELECTED_NAME_AIR_PX`, the widest). */
const DISC_AIR_PX = 8;
/** The room an opened star's names keep from the free map's edge (`--map-graph-frame-margin-px`), and what a mark growing from its smallest to `STAR_OPEN_R_PX` pushes its name out by. */
const EDGE_PX = 32 + 12;

/** The air a name's glyphs keep from an edge tag's plate: the name's pad (`--map-graph-name-pad-px`) and the tag's own (`TAG_AIR_PX`). */
const TAG_GAP_PX = 3 + 3;
/** How far two marks may overlap before the frame says one crosses the other (`ROOM_GONE_PX`). */
const CROSSES_PX = 0.5;

/** An element's dot this large was grown by its opened star, whose names keep off it. */
const GROWN_DOT_PX = 10;

const about = (x: number, y: number, b: Box): Box => ({ minX: x + b.minX, maxX: x + b.maxX, minY: y + b.minY, maxY: y + b.maxY });
const meet = (a: Box, b: Box) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

/**
 * What has taken the place a name stood in, null when nothing has. The chosen concept's name gives its
 * place to a domain's disc or title, never to a capability's disc, which steps aside from it, nor to
 * the project's faint title.
 */
function taker(now: Dial, own: Disc, was: Standing, panels: readonly Box[]): string | null {
  const free = now.freeRect;
  const homes = new Map(map.probe().nodes().map((n) => [n.id, n]));
  const home = homes.get(own.id!)!;
  const marks = new Map([...now.discs, ...now.glyphs].map((m) => [m.id, m]));
  const isChosen = own.id === map.selected();
  for (const row of was.rows) {
    const place = about(own.x, own.y, row);
    if (place.minX < free.minX + EDGE_PX || place.maxX > free.maxX - EDGE_PX || place.minY < free.minY + EDGE_PX || place.maxY > free.maxY - EDGE_PX) return "the free map's edge";
    if (panels.some((panel) => meet(place, panel))) return "a panel";
    // A line whose far end has left the free map ends at a tag that names it, and the tag moves along the edge.
    let onTag = false;
    eachDrawnExitTag((x0, y0, x1, y1) => (onTag ||= meet(place, { minX: x0 - TAG_GAP_PX, minY: y0 - TAG_GAP_PX, maxX: x1 + TAG_GAP_PX, maxY: y1 + TAG_GAP_PX })));
    if (onTag) return "an edge tag";
    // The dots of its own elements stand still beside its mark, and an opened star grows them.
    const dot = map.probe().nodes().find((n) => n.kind === "element" && n.radius >= GROWN_DOT_PX && meet(place, { minX: n.x - n.radius, maxX: n.x + n.radius, minY: n.y - n.radius, maxY: n.y + n.radius }));
    if (dot) return `${dot.id}'s dot`;
    for (const zoom of NEAR_ZOOMS) {
      const disc = now.discs.find((d) => {
        const to = d.id === null || d.id === own.id || (isChosen && d.id.startsWith("capability:")) ? undefined : homes.get(d.id);
        if (!to) return false;
        const c = { x: own.x + (to.x - home.x) * zoom, y: own.y + (to.y - home.y) * zoom };
        return Math.hypot(Math.max(place.minX - c.x, 0, c.x - place.maxX), Math.max(place.minY - c.y, 0, c.y - place.maxY)) < d.r + DISC_AIR_PX;
      });
      if (disc) return `${disc.id}'s disc`;
      // Any concept's name, a title and its count line, and an element's of the fan alike.
      const name = [...now.texts, ...now.fadingTexts].find((t) => {
        const m = t.id === null || t.id === own.id || (isChosen && t.role === "project") ? undefined : marks.get(t.id);
        return m !== undefined && meet(place, about((m.x - own.x) * (zoom - 1), (m.y - own.y) * (zoom - 1), t.box));
      });
      if (name) return `${name.id}'s name`;
    }
  }
  return null;
}

/** Which quarter of the capabilities, in the order of their ids, each window zooms in on: together they take every one, and three windows take one that once left there. */
const QUARTER = { "1410x840": 2, "1280x800": 3, "1512x949": 0, "1920x1080": 1 } as const;
/** The fastest a disc may move off its own place, px per ms: twice the pace a mark steps at (`--map-graph-mark-px-per-ms`). One that hops past the chosen name moves by the name's height and its own width at once. */
const STEP_PX_PER_MS = 0.2;

/**
 * Zooms in on `id` until it stands alone and back out, and lists each capability's name that left its
 * side of a disc still in the free map though nothing took its place: on the way out the chosen
 * concept's alone, as the names round it close up. The discs beside a chosen concept's name glide out
 * from under it, and while one does the name stands on its backing.
 */
async function leftForNothing(id: string): Promise<string[]> {
  const chosen = map.dial().discs.find((d) => d.id === id)!;
  const panels = map.covers().map((c) => c.box);
  const left: string[] = [];
  let before = new Map<string, Standing>();
  let steps = new Map<string, { x: number; y: number }>();
  let drawnAt = Number.NaN;
  let out = false;
  const look = () => {
    const now = map.dial();
    const zoom = now.zoomRatio.toFixed(2);
    const discs = new Map(now.discs.map((d) => [d.id, d]));
    const names = new Map<string, Standing>();
    for (const t of now.texts) {
      const d = t.role === "capability" && t.id !== null ? discs.get(t.id) : undefined;
      if (d) names.set(t.id!, { side: t.side, rows: now.texts.filter((row) => row.id === t.id && row.side === t.side).map((row) => about(-d.x, -d.y, row.box)) });
    }
    const { minX, maxX, minY, maxY } = now.freeRect;
    for (const [name, was] of before) {
      if (out && name !== id) continue;
      const own = discs.get(name);
      if (names.get(name)?.side === was.side || !own || own.x - own.r < minX || own.x + own.r > maxX || own.y - own.r < minY || own.y + own.r > maxY) continue;
      if (taker(now, own, was, panels) === null) left.push(`${id}: ${name} at zoom ${zoom}${names.has(name) ? " takes another side" : " is dropped"}`);
    }
    before = names;
    if (map.selected() !== id || !id.startsWith("capability:")) return;
    const were = steps;
    steps = new Map();
    const mayMove = (now.drawnAt - drawnAt) * STEP_PX_PER_MS;
    drawnAt = now.drawnAt;
    const own = now.texts.filter((t) => t.id === id);
    for (const home of map.probe().nodes()) {
      const d = home.id === id || home.kind !== "capability" ? undefined : discs.get(home.id);
      if (!d) continue;
      const step = { x: d.x - home.x, y: d.y - home.y };
      const was = were.get(home.id);
      if (was && Math.hypot(step.x - was.x, step.y - was.y) > mayMove) left.push(`${id}: ${home.id} hops at zoom ${zoom}`);
      steps.set(home.id, step);
      if (own.some(({ box, backed }) => !backed && Math.hypot(Math.max(box.minX - d.x, 0, d.x - box.maxX), Math.max(box.minY - d.y, 0, d.y - box.maxY)) < d.r - CROSSES_PX)) left.push(`${id}: its name crosses ${home.id} with no backing at zoom ${zoom}`);
    }
  };
  look();
  for (let turn = 0; turn < 6; turn += 1) await map.stage().play(wheelTrace(map.onPage(chosen), [-80, -80, -80], MOUSE_60.reportEveryMs), look);
  out = true;
  for (let turn = 0; turn < 8; turn += 1) await map.stage().play(wheelTrace(map.onPage(chosen), [80, 80, 80], MOUSE_60.reportEveryMs), map.selected() === id ? look : undefined);
  return left;
}

/** What today's map breaks, by window and what is pressed: a name shown at one zoom must also fit at the next, the map's own trade. A fixed one leaves this list. */
const KNOWN: Record<string, readonly string[]> = {
  "1280x800 the star opened": ["domain:human-workbench: capability:agent-work-visibility at zoom 8.94 is dropped"],
};

describe.each(["1410x840", "1280x800", "1512x949", "1920x1080"] as const)("zooming in on Flat in a %s window", (room) => {
  it.each([["the capability chosen", "capability:", true], ["the capability pointed at", "capability:", false], ["the star opened", "domain:", true]] as const)("keeps every name where it stands until something takes its place, on %s", async (what, kind, press) => {
    map = await openSimulatedMap({ room });
    const left: string[] = [];
    const ids = map.dial().discs.flatMap((d) => (d.id?.startsWith(kind) ? [d.id] : [])).sort();
    expect(ids.length).toBeGreaterThan(kind === "domain:" ? 3 : 30);
    for (const id of kind === "domain:" ? ids : ids.filter((_, i) => i % 4 === QUARTER[room])) {
      if (press) map.press(id);
      else map.hover(map.dial().discs.find((d) => d.id === id)!);
      map.settle();
      left.push(...await leftForNothing(id));
      map.deselect();
      map.leave();
      map.settle();
    }
    expect(left).toEqual(KNOWN[`${room} ${what}`] ?? []);
  });
});
