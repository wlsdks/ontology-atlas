import { afterEach, describe, expect, it, vi } from "vitest";

import { MOUSE_60, wheelTrace } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";
import type { Box } from "../../dial/dial-shapes";

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Dial = ReturnType<SimulatedMap["dial"]>;
type Disc = Dial["discs"][number];
/** A name's box from its concept's mark, which it holds at every zoom. */
interface Standing { side: number; box: Box }

/** Names are admitted for a whole zoom step, so a mark or a name counts wherever the step before or after this frame draws it. */
const NEAR_ZOOMS = [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25];
/** The air a name keeps from a disc not its own (`SELECTED_NAME_AIR_PX`, the widest). */
const DISC_AIR_PX = 8;
/** The room an opened star's names keep from the free map's edge (`--map-graph-frame-margin-px`), and what a mark growing from its smallest to `STAR_OPEN_R_PX` pushes its name out by. */
const EDGE_PX = 32 + 12;

/** An element's dot this large was grown by its opened star, whose names keep off it. */
const GROWN_DOT_PX = 10;

const about = (x: number, y: number, b: Box): Box => ({ minX: x + b.minX, maxX: x + b.maxX, minY: y + b.minY, maxY: y + b.maxY });
const meet = (a: Box, b: Box) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

/** What has taken the place a name stood in, null when nothing has. */
function taker(now: Dial, own: Disc, was: Standing, panels: readonly Box[]): string | null {
  const place = about(own.x, own.y, was.box);
  const free = now.freeRect;
  if (place.minX < free.minX + EDGE_PX || place.maxX > free.maxX - EDGE_PX || place.minY < free.minY + EDGE_PX || place.maxY > free.maxY - EDGE_PX) return "the free map's edge";
  if (panels.some((panel) => meet(place, panel))) return "a panel";
  const at = new Map(now.discs.map((d) => [d.id, d]));
  // A disc is drawn stepped aside from the chosen concept's name, so its own place on the map says whether it takes the name's.
  const homes = new Map(map.probe().nodes().map((n) => [n.id, n]));
  const home = homes.get(own.id!)!;
  // The dots of its own elements stand still beside its mark, and an opened star grows them.
  const dot = map.probe().nodes().find((n) => n.kind === "element" && n.radius >= GROWN_DOT_PX && meet(place, { minX: n.x - n.radius, maxX: n.x + n.radius, minY: n.y - n.radius, maxY: n.y + n.radius }));
  if (dot) return `${dot.id}'s dot`;
  for (const zoom of NEAR_ZOOMS) {
    const moved = (d: Disc) => ({ x: own.x + (d.x - own.x) * zoom, y: own.y + (d.y - own.y) * zoom });
    const disc = now.discs.find((d) => {
      const to = d.id === null || d.id === own.id ? undefined : homes.get(d.id);
      if (!to) return false;
      const c = { x: own.x + (to.x - home.x) * zoom, y: own.y + (to.y - home.y) * zoom };
      const apart = Math.hypot(Math.max(place.minX - c.x, 0, c.x - place.maxX), Math.max(place.minY - c.y, 0, c.y - place.maxY));
      // A capability's disc steps aside for the chosen concept's name until its centre comes under it.
      return own.id === map.selected() && d.id!.startsWith("capability:") ? apart === 0 : apart < d.r + DISC_AIR_PX;
    });
    if (disc) return `${disc.id}'s disc`;
    const name = [...now.texts, ...now.fadingTexts].find((t) => {
      const d = t.id === null || t.id === own.id ? undefined : at.get(t.id);
      if (!d) return false;
      const c = moved(d);
      return meet(place, about(c.x - d.x, c.y - d.y, t.box));
    });
    if (name) return `${name.id}'s name`;
  }
  return null;
}

/**
 * The name a zoom still takes from its place for nothing, by window. A fixed one leaves this list.
 * - It stood where the frame put it while its own place ran under the edge; once its own place shows it goes back there.
 */
const KNOWN: Record<string, readonly string[]> = { "1410x840 the star opened": ["domain:human-workbench: capability:meaning-write-review at zoom 3.75 is dropped"] };
/** Every sixth concept of a kind, so the run stays short. */
const ONE_IN = 6;

/** Zooms in on `id` until it stands alone, and lists each capability's name that left its side of a disc still in the free map though nothing took its place. */
async function leftForNothing(id: string): Promise<string[]> {
  const chosen = map.dial().discs.find((d) => d.id === id)!;
  const panels = map.covers().map((c) => c.box);
  const left: string[] = [];
  let before = new Map<string, Standing>();
  const look = () => {
    const now = map.dial();
    const discs = new Map(now.discs.map((d) => [d.id, d]));
    const names = new Map<string, Standing>();
    for (const t of now.texts) {
      const d = t.role === "capability" && t.id !== null ? discs.get(t.id) : undefined;
      if (d) names.set(t.id!, { side: t.side, box: about(-d.x, -d.y, t.box) });
    }
    const { minX, maxX, minY, maxY } = now.freeRect;
    for (const [name, was] of before) {
      const own = discs.get(name);
      if (names.get(name)?.side === was.side || !own || own.x - own.r < minX || own.x + own.r > maxX || own.y - own.r < minY || own.y + own.r > maxY) continue;
      if (taker(now, own, was, panels) === null) left.push(`${id}: ${name} at zoom ${now.zoomRatio.toFixed(2)}${names.has(name) ? " takes another side" : " is dropped"}`);
    }
    before = names;
  };
  look();
  for (let turn = 0; turn < 6; turn += 1) await map.stage().play(wheelTrace(map.onPage(chosen), [-80, -80, -80], MOUSE_60.reportEveryMs), look);
  return left;
}

describe.each(["1410x840", "1280x800", "1512x949", "1920x1080"] as const)("zooming in on Flat in a %s window", (room) => {
  it.each([["the capability chosen", "capability:", true], ["the capability pointed at", "capability:", false], ["the star opened", "domain:", true]] as const)("keeps every name where it stands until something takes its place, on %s", async (what, kind, press) => {
    map = await openSimulatedMap({ room });
    const left: string[] = [];
    const ids = map.dial().discs.flatMap((d) => (d.id?.startsWith(kind) ? [d.id] : []));
    for (const id of kind === "domain:" ? ids : ids.filter((_, i) => i % ONE_IN === 0)) {
      if (press) map.press(id);
      else map.hover(map.dial().discs.find((d) => d.id === id)!);
      map.settle();
      left.push(...await leftForNothing(id));
      map.deselect();
      const at = map.onPage(map.dial().discs.find((d) => d.id === id)!);
      for (let turn = 0; turn < 8; turn += 1) await map.stage().play(wheelTrace(at, [80, 80, 80], MOUSE_60.reportEveryMs));
      map.leave();
      map.settle();
    }
    expect(left).toEqual(KNOWN[`${room} ${what}`] ?? []);
  }, 120_000);
});
