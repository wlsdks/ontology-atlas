import { layOutFlatGraph } from "../../../../../tests/helpers/flat-layout";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "../../../../../tests/helpers/map-model";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";

import type { DialLabels, DialModel } from "../../dial/dial-shapes";
import { cachedGraphAttention } from "../attention";
import type { FlatGraphLayout } from "../flat-graph-shapes";
import { admittedNames } from "../names";
import { domainStarIds } from "../open-star";
import { resolveFlatGraphTokens } from "../tokens";
import type { NameAdmission, NameInput } from "./placed-name";
import { zoomStep } from "./zoom-step";

const KINDS = new Set(["project", "domain", "capability", "element"]);

function dogfoodModel(): DialModel {
  const d = frozenVaultDerivation();
  const treeNodes: MapConcept[] = (d.nodes as { id: string; kind: string; title?: string }[])
    .filter((n) => KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as MapConcept["kind"] }));
  const treeEdges: MapRelation[] = (d.edges as { from: string; to: string; type: string }[])
    .map((e) => ({ source: e.from, target: e.to, relationType: e.type }));
  return mapModelOf(treeNodes, treeEdges);
}

function cssValues(): Map<string, string> {
  const values = new Map<string, string>();
  for (const file of ["app/styles/map-graph-tokens.css", "app/styles/tokens.css", "app/styles/base-map-tokens.css"]) {
    const css = readFileSync(join(process.cwd(), file), "utf8");
    for (const m of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!values.has(m[1]!)) values.set(m[1]!, m[2]!.trim());
  }
  return values;
}

const TOKENS = resolveFlatGraphTokens((v) => cssValues().get(v) ?? "");
const LABELS: DialLabels = {
  units: (c, e) => `${c} capabilities · ${e} elements`, stale: (n) => `${n} stale`, orphans: (n) => `${n} unplaced`, more: (n) => `+${n}`,
  reading: () => "", settling: () => "", linksShown: () => "",
};
const measure = (text: string, font: string) => text.length * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12) * 0.6;
const model = dogfoodModel();
/** Laid out by the app's Rust code (`site-data layout`), as the map is. */
const layout: FlatGraphLayout = (() => {
  return layOutFlatGraph(model, TOKENS.layout);
})();
/** The zoom that fits the whole graph in a 1410x840 map. */
const FIT = Math.min(1410 / (layout.extent.maxX - layout.extent.minX), 840 / (layout.extent.maxY - layout.extent.minY));
/** Element names show from twice the fit: the median element pitch that puts the threshold there. */
const PITCH = TOKENS.paint.elementNameSpacingPx / (2 * FIT);

/** A camera easing between `from` and `to` times the fit and back, `trips` times, one scale per 60 Hz frame of a 600 ms zoom. */
function sweep(from: number, to: number, trips: number): number[] {
  const leg = (a: number, b: number) => Array.from({ length: 36 }, (_, i) => FIT * a * Math.pow(b / a, (1 - Math.cos((Math.PI * (i + 1)) / 36)) / 2));
  return Array.from({ length: trips }, () => [...leg(from, to), ...leg(to, from)]).flat();
}

type Attention = Pick<NameInput, "lit" | "focusId" | "attentionKey" | "selected" | "named" | "reach" | "lines" | "openStarId" | "asked" | "fresh">;
const REST: Attention = { lit: null, focusId: null, attentionKey: "rest", selected: false, named: new Set(), reach: null, lines: [], openStarId: null };
function openStar(domainId: string): Attention {
  const a = cachedGraphAttention(model, domainId, true);
  return { lit: a.lit, focusId: a.focusId, attentionKey: a.key, selected: a.selected, named: a.named, reach: a.reach, lines: a.lines, openStarId: domainId };
}
function selected(capabilityId: string): Attention {
  const a = cachedGraphAttention(model, capabilityId, true);
  return { lit: a.lit, focusId: a.focusId, attentionKey: a.key, selected: a.selected, named: a.named, reach: a.reach, lines: a.lines, openStarId: null };
}

function namesAt(on: FlatGraphLayout, scale: number, attention: Attention): NameAdmission {
  return admittedNames({
    model, layout: on, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
    elementLabel: (id) => id, staleByDomain: null, discRadius: () => 4,
    elementSpacingPx: PITCH * scale, hubCaption: null, ...attention,
  });
}

const shows = (scale: number) => PITCH * scale >= TOKENS.paint.elementNameSpacingPx;
/** Four zooms in and back past the zoom element names begin at. */
const TRIPS = 4;
const CROSSING = sweep(1, 4, TRIPS);

it("asks the step element names begin in at both visibilities, over and over", () => {
  expect(CROSSING.filter((s, i) => i > 0 && shows(s) !== shows(CROSSING[i - 1]!)).length).toBeGreaterThanOrEqual(7);
  const threshold = zoomStep(2 * FIT, TOKENS.paint.zoomStepsPerOctave);
  expect(new Set(CROSSING.filter((s) => zoomStep(s, TOKENS.paint.zoomStepsPerOctave) === threshold).map(shows))).toEqual(new Set([false, true]));
});

it("admits at rest, at each zoom step, the names that element-name visibility's own zoom history admits, however often the zoom crosses the threshold", () => {
  const crossing = { ...layout };
  // Each visibility on a layout of its own sees only its own zooms, so its cache never meets the
  // threshold: what it admits is what the zoom's history at that visibility admits.
  const alone = { false: { ...layout }, true: { ...layout } };
  let namedElements = 0;
  for (const scale of CROSSING) {
    const got = namesAt(crossing, scale, REST);
    const want = namesAt(alone[`${shows(scale)}`], scale, REST);
    // A step rounds to -0 just under the unit scale; the cache's map keys treat it as 0.
    expect(got.step + 0).toBe(zoomStep(scale, TOKENS.paint.zoomStepsPerOctave) + 0);
    expect(got).toEqual(want);
    if (got.names.some((n) => n.role === "element")) namedElements += 1;
  }
  expect(namedElements).toBeGreaterThan(0);
});

describe.each([
  ["beside an open star", () => openStar("domain:human-workbench")],
  ["round a selected capability", () => selected(domainStarIds(model, "domain:human-workbench").capabilities[0]!)],
] as const)("%s", (_, attentionOf) => {
  it("keeps every name on its side where element names begin or end", () => {
    const attention = attentionOf();
    const on = { ...layout };
    const swung: string[] = [];
    let before: NameAdmission | null = null;
    let shared = 0;
    for (const [i, scale] of CROSSING.entries()) {
      const now = namesAt(on, scale, attention);
      if (before !== null && before.step === now.step && shows(scale) !== shows(CROSSING[i - 1]!)) {
        for (const [id, side] of now.sides) {
          if (model.capabilityOf.has(id) || !before.sides.has(id)) continue;
          shared += 1;
          if (before.sides.get(id) !== side) swung.push(`${id} ${before.sides.get(id)} -> ${side}`);
        }
      }
      before = now;
    }
    expect(shared).toBeGreaterThan(10);
    expect(swung).toEqual([]);
  });
});

/** Which of `trips` zooms from the overview to 8 times it and back place a name again, for each concept on a layout of its own. */
function placedAgain(trips: number, ids: readonly string[], attentionOf: (id: string) => Attention): number[] {
  const scales = sweep(1, 8, 1);
  const made = Array.from({ length: trips }, () => 0);
  for (const id of ids) {
    const attention = attentionOf(id);
    const on = { ...layout };
    const met = new Set<NameAdmission>();
    for (let trip = 0; trip < trips; trip += 1) {
      const held = met.size;
      for (const scale of scales) met.add(namesAt(on, scale, attention));
      if (met.size > held) made[trip]! += 1;
    }
  }
  return made;
}

it.each([
  ["domain's star open", () => model.domains.map((d) => d.id), openStar],
  ["capability selected", () => [...model.capabilityById.keys()], selected],
] as const)("settles by the fourth zoom in and back with any %s: each later one is answered from what is held", (_, idsOf, attentionOf) => {
  const ids = idsOf();
  expect(ids.length).toBeGreaterThan(3);
  const made = placedAgain(6, ids, attentionOf);
  expect(made[0]).toBe(ids.length);
  expect(made.slice(3)).toEqual([0, 0, 0]);
});

describe("a path the person asked for", () => {
  /** Two capabilities the overview leaves unnamed, and an element no element name reaches at this zoom. */
  const atRest = new Set(namesAt({ ...layout }, FIT, REST).names.map((n) => n.id));
  const unnamed = [...model.capabilityById.keys()].filter((id) => !atRest.has(id));
  const asked = [unnamed[0]!, [...model.capabilityOf.keys()][0]!, unnamed.at(-1)!];

  it("names both ends and what lies between, which the names at rest had crowded out", () => {
    const named = new Set(namesAt({ ...layout }, FIT, { ...REST, asked }).names.map((n) => n.id));
    expect(asked.filter((id) => !named.has(id))).toEqual([]);
  });

  it("is answered for the path asked, not for the one drawn before it on the same map", () => {
    const shared = { ...layout };
    namesAt(shared, FIT, { ...REST, asked: [unnamed[1]!, unnamed[2]!] });
    expect(namesAt(shared, FIT, { ...REST, asked })).toEqual(namesAt({ ...layout }, FIT, { ...REST, asked }));
    expect(namesAt(shared, FIT, REST)).toEqual(namesAt({ ...layout }, FIT, REST));
  });
});

describe("what an agent just changed", () => {
  /** Far enough out that the names at rest leave many capabilities without one. */
  const OUT = FIT * 0.6;
  const shared = { ...layout };
  const atRest = namesAt(shared, OUT, REST);
  const unnamed = [...model.capabilityById.keys()].filter((id) => !atRest.ids.has(id));
  const boxesOf = (admission: NameAdmission) => admission.names.map((n) => {
    const at = layout.positions.get(n.id)!;
    return { id: n.id, minX: at.x * OUT + n.box.minX, maxX: at.x * OUT + n.box.maxX, minY: at.y * OUT + n.box.minY, maxY: at.y * OUT + n.box.maxY };
  });

  it("is named where it stands though the names at rest crowd it out, over no other concept's name and beside nearly all of them", () => {
    expect(unnamed.length).toBeGreaterThan(5);
    const named = unnamed.filter((id) => {
      const made = namesAt(shared, OUT, { ...REST, fresh: [id] });
      const lost = [...atRest.ids].filter((other) => !made.ids.has(other));
      expect(lost.length, `${id} pushed out ${lost.join(", ")}`).toBeLessThanOrEqual(2);
      const boxes = boxesOf(made);
      const own = boxes.filter((b) => b.id === id);
      for (const a of own) for (const b of boxes) if (b.id !== id) expect(a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY, `${id} over ${b.id}`).toBe(false);
      return own.length > 0;
    });
    // Measured on the frozen map: 9 of the 12 the names at rest leave out; the other 3 have no clear side.
    expect(named.length).toBeGreaterThanOrEqual(Math.floor(unnamed.length * 0.7));
  });

  it("leaves the names at rest as they were once the mark is gone", () => {
    namesAt(shared, OUT, { ...REST, fresh: [unnamed[0]!] });
    expect(namesAt(shared, OUT, REST)).toBe(atRest);
  });
});
