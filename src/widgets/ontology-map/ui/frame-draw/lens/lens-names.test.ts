import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { layOutFlatGraph } from "../../../../../../tests/helpers/flat-layout";
import { mapModelOf } from "../../../../../../tests/helpers/map-model";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import type { DialLabels, DialModel } from "../../../dial/dial-shapes";
import { cachedGraphAttention } from "../../../flat-graph/attention";
import { admittedNames } from "../../../flat-graph/names";
import type { NameInput, PlacedName } from "../../../flat-graph/names/placed-name";
import { withTail } from "../../../flat-graph/names/sides";
import { resolveFlatGraphTokens } from "../../../flat-graph/tokens";

const KINDS = new Set(["project", "domain", "capability", "element"]);

function dogfoodModel(): DialModel {
  const d = frozenVaultDerivation();
  const nodes: MapConcept[] = (d.nodes as { id: string; kind: string; title?: string }[])
    .filter((n) => KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as MapConcept["kind"] }));
  const edges: MapRelation[] = (d.edges as { from: string; to: string; type: string }[]).map((e) => ({ source: e.from, target: e.to, relationType: e.type }));
  return mapModelOf(nodes, edges);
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
const layout = layOutFlatGraph(model, TOKENS.layout);
const FIT = Math.min(1410 / (layout.extent.maxX - layout.extent.minX), 840 / (layout.extent.maxY - layout.extent.minY));

type Attention = Pick<NameInput, "lit" | "focusId" | "attentionKey" | "selected" | "named" | "reach" | "lines" | "openStarId">;
const REST: Attention = { lit: null, focusId: null, attentionKey: "rest", selected: false, named: new Set(), reach: null, lines: [], openStarId: null };

const capabilitiesOf = ({ capabilityById }: DialModel) => [...capabilityById.keys()];

function namesAt(attention: Attention, tails: ReadonlyMap<string, number> | null, positions = layout.positions, heldSides: NameInput["heldSides"] = null) {
  return admittedNames({
    model, layout: { ...layout, positions }, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale: FIT, growth: 1,
    elementLabel: (id) => id, staleByDomain: null, discRadius: () => 4,
    elementSpacingPx: 0, hubCaption: null, tails, heldSides, ...attention,
  }).names;
}

const named = (names: readonly PlacedName[]) => new Set(names.filter((n) => n.role === "capability").map((n) => n.id));

describe("a place the lens counts keeps its name", () => {
  const capabilities = [...model.capabilityById.keys()];
  const unnamed = capabilities.filter((id) => !named(namesAt(REST, null)).has(id));
  const tails = new Map(unnamed.slice(0, 8).map((id) => [id, 2]));

  it("at the overview a counted capability the crowd left unnamed is named, with room for its count", () => {
    expect(unnamed.length, "the overview leaves some capability unnamed").toBeGreaterThanOrEqual(tails.size);
    const names = namesAt(REST, tails);
    for (const id of tails.keys()) {
      const name = names.find((n) => n.id === id && n.role === "capability");
      expect(name, id).toBeDefined();
      expect(name!.tail, id).toBeDefined();
    }
  });

  it("under a selection, the counted places are still named beside the selection's own", () => {
    const focus = capabilities.find((id) => !tails.has(id))!;
    const a = cachedGraphAttention(model, focus, true);
    const names = named(namesAt({ lit: a.lit, focusId: a.focusId, attentionKey: a.key, selected: true, named: a.named, reach: a.reach, lines: a.lines, openStarId: null }, tails));
    expect(names.has(focus)).toBe(true);
    for (const id of tails.keys()) expect(names.has(id), id).toBe(true);
  });
});

describe("the ends of a lens's lines", () => {
  /** Two ends between four more discs that crowd them, in screen px, with the rest of the map well below. */
  const crowd = new Map([[25, -5], [50, 0], [-50, 0], [55, -15], [-5, -25], [15, 25]].map((at, k) => [capabilitiesOf(model)[k]!, at]));
  const placeOf = (id: string, y: number) => crowd.has(id) ? { x: layout.extent.minX + (400 + crowd.get(id)![0]!) / FIT, y: layout.extent.minY + (100 + crowd.get(id)![1]!) / FIT } : { x: layout.positions.get(id)!.x, y: y + 400 / FIT };
  const positions = new Map([...layout.positions].map(([id, { y }]) => [id, placeOf(id, y)]));

  it("are named with no room kept for a count, and not over each other while a side is clear of names", () => {
    const ends = [...crowd.keys()].slice(0, 2);
    const names = namesAt(REST, new Map(ends.map((id) => [id, 0])), positions).filter((n) => ends.includes(n.id));
    expect(names.map((n) => n.tail)).toEqual([undefined, undefined]);
    const [a, b] = names.map(({ id, box }) => {
      const { x, y } = positions.get(id)!;
      return { minX: x * FIT + box.minX, maxX: x * FIT + box.maxX, minY: y * FIT + box.minY, maxY: y * FIT + box.maxY };
    });
    expect(a!.minX < b!.maxX && b!.minX < a!.maxX && a!.minY < b!.maxY && b!.minY < a!.maxY).toBe(false);
  });

  it("stand on the side the lines hold for them, over a disc that crowds it, and stay there under the pointer", () => {
    const ends = [...crowd.keys()].slice(0, 2);
    const tails = new Map(ends.map((id) => [id, 0]));
    const alignOf = (attention: Attention, sides: ReadonlyMap<string, "right" | "left">) =>
      ends.map((id) => namesAt(attention, tails, positions, sides).find((n) => n.id === id)?.align);
    const pointed = cachedGraphAttention(model, ends[0]!, false);
    const hover: Attention = { lit: pointed.lit, focusId: pointed.focusId, attentionKey: pointed.key, selected: false, named: pointed.named, reach: pointed.reach, lines: pointed.lines, openStarId: null };
    for (const [first, second] of [["left", "right"], ["right", "left"]] as const) {
      const sides = new Map([[ends[0]!, first], [ends[1]!, second]]);
      const stands = [first, second].map((side) => (side === "right" ? "left" : "right"));
      expect(alignOf(REST, sides)).toEqual(stands);
      expect(alignOf(hover, sides)).toEqual(stands);
    }
  });

  it("a domain's title held above stands over its disc, and over one that crowds it there", () => {
    const id = [...model.domainById.keys()][0]!;
    const { x, y } = layout.positions.get(id)!;
    const crowded = new Map(layout.positions).set(capabilitiesOf(model)[0]!, { x, y: y - 30 / FIT });
    const titleOf = (sides: NameInput["heldSides"]) => namesAt(REST, new Map([[id, 0]]), crowded, sides).find((n) => n.id === id && n.role === "domain")!;
    expect(titleOf(null).box.minY).toBeGreaterThan(0);
    expect(titleOf(new Map([[id, "above"]])).box.maxY).toBeLessThan(0);
  });
});

describe("a counted name keeps its count after it", () => {
  const base = (align: CanvasTextAlign, dx: number): PlacedName => {
    const w = measure("Map camera", "560 11.5px Inter");
    const box = align === "left" ? { minX: dx - 3, maxX: dx + w + 3 } : align === "right" ? { minX: dx - w - 3, maxX: dx + 3 } : { minX: dx - w / 2 - 3, maxX: dx + w / 2 + 3 };
    return { id: "a", role: "capability", text: "Map camera", font: "560 11.5px Inter", dx, dy: 0, align, box: { ...box, minY: -9, maxY: 9 } };
  };
  it.each([["left", 10], ["right", -10], ["center", 0]] as const)("on a %s-aligned name the figures start after the text, inside the box, and a name left of its mark still ends where it did", (align, dx) => {
    const n = base(align, dx);
    const t = withTail(n, 2, measure);
    const w = measure(n.text, n.font);
    const textEnd = align === "left" ? t.dx + w : align === "right" ? t.dx : t.dx + w / 2;
    expect(t.tail!.dx + t.dx, "the count starts after the text").toBeGreaterThan(textEnd);
    expect(t.dx + t.tail!.dx + t.tail!.width).toBeCloseTo(t.box.maxX - (n.box.maxX - (align === "left" ? dx + w : align === "right" ? dx : dx + w / 2)));
    if (align === "right") expect(t.box.maxX).toBe(n.box.maxX);
    expect(t.tail!.font).toBe("510 11.5px Inter");
  });
});

describe("a counted name is named once", () => {
  it("across zoom steps, a counted name the step below held is not placed a second time", () => {
    const counted = new Map([...model.capabilityById.keys()].slice(0, 12).map((id) => [id, 2]));
    const on = { ...layout };
    for (const scale of [FIT, FIT * 1.4, FIT * 2, FIT * 1.4]) {
      const names = admittedNames({
        model, layout: on, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
        elementLabel: (id) => id, staleByDomain: null, discRadius: () => 4,
        elementSpacingPx: 0, hubCaption: null, tails: counted, ...REST,
      }).names.filter((n) => n.role === "capability");
      expect(names.length, `at ${scale}`).toBe(new Set(names.map((n) => n.id)).size);
    }
  });
});
