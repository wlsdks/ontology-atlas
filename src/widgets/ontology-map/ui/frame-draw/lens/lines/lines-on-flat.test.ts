import { afterEach, describe, expect, it, vi } from "vitest";
import { TOKENS } from "../../../../../../../tests/helpers/map-motion/flat-frames";
import { coveredHeads, crowdedStubs, linesWithoutNumber, moved } from "../../../../../../../tests/helpers/map-motion/lens-line-marks";
import { framing, judgedDogfood, LinesOnFlat, storefront, type Seen } from "../../../../../../../tests/helpers/map-motion/lens-lines-on-flat";
import { FLAT_LINE_BITS } from "../../../../flat-graph/attention";
import { clearDialFrame, dialFrameSummary } from "../../../../dial/frame/frame";
import { crossingsOf } from "./line-scene";
import { arcCrossesBox } from "../../../../flat-graph/names/lit-lines";
import type { MapLensLine } from "./line-set";

vi.mock("../../../../flat-graph/tokens", async (actual) => ({ ...(await actual<object>()), readFlatGraphTokens: () => TOKENS }));

const line = (number: MapLensLine["number"], from: string, to: string | null): MapLensLine => ({ number, from: idOf(from), to: to && idOf(to) });
const idOf = (name: string) => (name.includes(":") ? name : `capability:${name}`);

const CROWDED = [
  line(1, "vault-graph-query", "meaning-write-safety"), line(2, "meaning-write-safety", "vault-graph-query"),
  line(3, "decision-queue", "agent-session-monitor"), line(4, "organization-folder", "library-workspace"),
  line(5, "repository-harness-view", "agent-session-monitor"), line(null, "scheduled-automations", "repository-harness-view"),
];
const TO_FOLDERS = [
  line(1, "agent-session-monitor", null), line(2, "agent-session-monitor", null), line(3, "desktop-download-decision", null),
  line(4, "vault-graph-query", "meaning-write-safety"), line(null, "organization-folder", null),
];
const STORE = [
  line(1, "cart", "checkout"), line(2, "payment-authorize", "cart"), line(3, "coupon-redeem", null),
  line(4, "domain:payment", "domain:payment"), line(5, "inquiry", "inquiry"),
];
const OVER_DIM_NAMES = [line(1, "change-review", "mac-app-use"), line(2, "organization-folder", "growth-with-agents")];
const BY_A_NAME_THE_POINTER_LIGHTS = [line(1, "wallet-payment", "product-pricing"), line(2, "checkout", "order-address-change")];
const TO_COMPONENTS = [
  line(1, "flash-sale", "element:cj-logistics"), line(2, "faq", null), line(3, "exchange-request", null), line(4, "element:sale-schedule", "element:customer-account"),
  line(5, "domain:fulfillment", "stock-reservation"), line(null, "payment-authorize", "order-address-change"),
];
const dogfood = judgedDogfood();
const store = storefront();

const namedAmong = (ids: ReadonlySet<string>, { names }: Seen) => new Set(names.map(({ id }) => id).filter((id) => ids.has(id)));

afterEach(() => clearDialFrame());

describe.each([
  ["five crowded lines and a weaker one", dogfood, CROWDED, 6],
  ["lines to folders", dogfood, TO_FOLDERS, 1],
  ["a small map, both ends of two lines in one disc", store, STORE, 2],
  ["lines to components and a domain", store, TO_COMPONENTS, 4],
  ["lines over dim names", dogfood, OVER_DIM_NAMES, 2],
  ["an arrowhead by a name the pointer lights", store, BY_A_NAME_THE_POINTER_LIGHTS, 2],
] as const)("%s", (_, world, lines, curves) => {
  it("shows every arrowhead whole and every number, zoomed in too", () => {
    const map = new LinesOnFlat(world, lines);
    const seen = map.run();
    expect(seen.plan.curves).toHaveLength(curves);
    expect(coveredHeads(seen, map.free)).toEqual([]);
    expect(linesWithoutNumber(seen)).toEqual([]);
    for (let step = 1; step <= 8; step += 1) {
      map.view = { ...map.view, zoom: map.view.zoom * 1.1 };
      map.run(17);
    }
    const near = map.run();
    expect(coveredHeads(near, map.free)).toEqual([]);
    expect(linesWithoutNumber(near)).toEqual([]);
  });

  it("moves no name and no number when a line is chosen or a concept pointed at", () => {
    const map = new LinesOnFlat(world, lines);
    const seen = map.run();
    for (const chosen of [lines.at(-1)!, lines[0]!, null]) {
      map.choose(chosen);
      expect(moved(seen, map.run(400))).toEqual([]);
    }
    const ends = new Set(lines.flatMap(({ from, to }) => (to === null ? [from] : [from, to])));
    for (const from of ends) {
      map.hovered = from;
      const pointed = map.run(400);
      expect(namedAmong(ends, pointed), from).toEqual(namedAmong(ends, seen));
      expect(moved(seen, pointed), from).toEqual([]);
      expect(coveredHeads(pointed, map.free), from).toEqual([]);
      map.hovered = null;
      expect(moved(seen, map.run(400)), `after ${from}`).toEqual([]);
    }
  });

  it("ends no stub at another concept", () => {
    const seen = new LinesOnFlat(world, lines).run();
    expect(seen.plan.stubs).toHaveLength(new Set(lines.filter(({ to }) => to === null).map(({ from }) => from)).size);
    expect(crowdedStubs(seen)).toEqual([]);
  });
});

it("rests every line behind a chosen one that is not drawn", () => {
  const map = new LinesOnFlat(dogfood, CROWDED);
  const inks = (seen: Seen) => seen.plan.curves.map(({ look }) => look.ink);
  expect(new Set(inks(map.run()))).toEqual(new Set([1]));
  map.choose({ from: "src/orders/", to: null, number: 3 });
  expect(Math.max(...inks(map.run(400)))).toBeLessThan(1);
});

it("names every end from before its lines come, and keeps it named while another is pointed at", () => {
  const map = new LinesOnFlat(dogfood, CROWDED);
  const ends = new Set(CROWDED.flatMap(({ from, to }) => [from, to!]));
  const named = (ms: number) => namedAmong(ends, map.run(ms));
  expect(named(100)).toEqual(ends);
  map.run();
  map.hovered = "capability:agent-session-monitor";
  expect(named(400)).toEqual(ends);
});

it("names a component a line ends at, at rest", () => {
  const lines = [line(1, "element:map-frame-loop", "agent-session-monitor")];
  const map = new LinesOnFlat(dogfood, lines, { ...framing(dogfood, lines), zoom: 1 });
  expect(map.run().names.map(({ id }) => id)).toContain("element:map-frame-loop");
});

it("takes an end's name out from under a panel that opens over it", () => {
  const map = new LinesOnFlat(dogfood, [line(1, "organization-folder", "library-workspace")]);
  const rightmost = (seen: Seen) => Math.max(...seen.names.filter(({ id }) => id === "capability:library-workspace").map(({ box }) => box.maxX));
  const before = rightmost(map.run());
  map.free = { ...map.free, maxX: before - 20 };
  const after = rightmost(map.run());
  expect(after).toBeGreaterThan(0);
  expect(after).toBeLessThanOrEqual(map.free.maxX);
});

it("takes no place anew when the legend under the map widens with what is pointed at", () => {
  const map = new LinesOnFlat(dogfood, CROWDED);
  const { minX, maxX, maxY } = map.free;
  map.chrome = [{ minX, maxX: minX + 400, minY: maxY + 4, maxY: maxY + 20 }];
  map.run();
  const { wakes } = map;
  map.hovered = "capability:agent-session-monitor";
  map.chrome = [{ minX, maxX: maxX - 40, minY: maxY + 4, maxY: maxY + 20 }];
  map.run(400);
  expect(map.wakes).toBe(wakes);
});

it("takes the dim name off a crossing, and leaves one that only a single line runs under", () => {
  const hidden = "capability:ontology-map";
  const lines = [line(1, "agent-work-visibility", "saved-constellations"), line(2, "vault-folder-session", "construction-guidance")];
  const ends = new Set(lines.flatMap(({ from, to }) => [from, to!]));
  const both = new LinesOnFlat(dogfood, lines).run();
  expect(crossingsOf(both.plan.curves[0]!.path, both.plan.curves[1]!.path)).toHaveLength(1);
  expect(both.names.map(({ id }) => id)).not.toContain(hidden);
  const overLine = both.names.filter(({ id, box }) => id.startsWith("capability:") && !ends.has(id) && both.plan.curves.some(({ path }) => arcCrossesBox(path, box)));
  expect(overLine).not.toEqual([]);
  for (const alone of lines) expect(new LinesOnFlat(dogfood, [alone], framing(dogfood, lines)).run().names.map(({ id }) => id)).toContain(hidden);
});

it("takes away a title a line had to run through, and no other", () => {
  const view = framing(dogfood, CROWDED);
  const titles = ({ names }: Seen) => names.filter(({ id }) => id.startsWith("domain:"));
  const without = titles(new LinesOnFlat(dogfood, [line(1, "vault-graph-query", null)], view).run());
  const seen = new LinesOnFlat(dogfood, CROWDED, view).run();
  const crossed = new Set(without.filter(({ box }) => seen.plan.curves.some(({ path }) => arcCrossesBox(path, box))).map(({ id }) => id));
  expect(crossed.size).toBeGreaterThan(0);
  expect(new Set(titles(seen).map(({ id }) => id))).toEqual(new Set(without.map(({ id }) => id).filter((id) => !crossed.has(id))));
});

it.each([
  ["stands across its disc", "flash-sale", "points-accrual", "domain:marketing", true],
  ["goes where the line runs there too", "flash-sale", "warehouse-picking", "domain:fulfillment", false],
])("a title a line runs through %s", (_, from, to, domain, isAcross) => {
  const lines = [line(1, from, to)];
  const view = framing(store, lines);
  const [below] = new LinesOnFlat(store, [line(1, from, null)], view).run().names.filter(({ id }) => id === domain);
  const map = new LinesOnFlat(store, lines, view);
  const seen = map.run();
  expect(arcCrossesBox(seen.plan.curves[0]!.path, below!.box)).toBe(true);
  const title = seen.names.filter(({ id }) => id === domain);
  expect(title.length > 0).toBe(isAcross);
  for (const { box } of title) {
    expect(box.maxY).toBeLessThan(below!.box.minY);
    expect(arcCrossesBox(seen.plan.curves[0]!.path, box)).toBe(false);
    expect(seen.names.filter(({ id, box: b }) => id !== domain && b.minX < box.maxX && box.minX < b.maxX && b.minY < box.maxY && box.minY < b.maxY)).toEqual([]);
  }
  expect(moved(seen, map.run())).toEqual([]);
});

it("draws no relation of a pointed concept beside the lens's lines, and a selection's as ever", () => {
  const relations = () => dialFrameSummary()!.lineKinds & (FLAT_LINE_BITS.needs | FLAT_LINE_BITS.neededBy);
  const map = new LinesOnFlat(dogfood, CROWDED);
  map.run();
  map.hovered = "capability:agent-session-monitor";
  map.run();
  expect(relations()).toBe(0);
  map.selected = map.hovered;
  map.run();
  expect(relations()).not.toBe(0);
});
