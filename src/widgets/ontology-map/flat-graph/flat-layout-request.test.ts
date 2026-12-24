import { describe, expect, it } from "vitest";

import { askFlatLayout } from "@/tests/helpers/flat-layout";
import { flatDialInput } from "@/tests/helpers/flat-world-inputs";
import { mapModelOf } from "@/tests/helpers/map-model";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";

import type { FlatGraphFrame, FlatGraphLayoutTokens, RememberedPins } from "./flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "./flat-layout-request";

const concept = (id: string): MapConcept => ({ id, label: id, kind: id.split(":")[0] as MapConcept["kind"] });
const held = (source: string, target: string): MapRelation => ({ source, target, relationType: "contains" });
const PLACED = [
  "project:shop", "domain:orders", "domain:billing", "capability:checkout", "capability:cart", "capability:invoice",
  "element:pay-button", "element:card-form", "element:basket", "element:receipt", "element:loose",
];
/** The shop as Rust models it: two domains, one element a domain holds itself, one concept nothing holds. */
const shop = mapModelOf(PLACED.map(concept), [
  held("project:shop", "domain:orders"), held("project:shop", "domain:billing"),
  held("domain:orders", "capability:checkout"), held("domain:orders", "capability:cart"), held("domain:billing", "capability:invoice"),
  held("capability:checkout", "element:pay-button"), held("capability:checkout", "element:card-form"),
  held("capability:cart", "element:basket"), held("domain:orders", "element:receipt"),
  { source: "capability:checkout", target: "capability:invoice", relationType: "depends_on" },
]);

const LAYOUT = flatDialInput().graph!.layout;
const title = { halfWidthPx: 60, topPx: -20, bottomPx: 20 };
const frame: FlatGraphFrame = { areaPx: { width: 1200, height: 800 }, titles: new Map([["domain:orders", title]]), compactTitles: new Map([["domain:orders", title]]), capDiscPx: 12, hubPx: 30 };

describe("toFlatLayoutRequest", () => {
  it("asks about the graph the model was made of, with the tokens the layout reads and no other", () => {
    const request = toFlatLayoutRequest(shop, { ...LAYOUT, paintOnly: 1 } as FlatGraphLayoutTokens, null, frame);

    expect(request.about).toBe(shop.about);
    expect(request.only).toBeNull();
    expect(request.frame).toEqual(frame);
    expect(request.pins).toBeNull();
    expect(Object.keys(request.tokens)).toHaveLength(19);
    expect(request.tokens).not.toHaveProperty("paintOnly");
  });

  it("carries the session's pins, their fitted scales and the names drawn, and none where the pins remember none", () => {
    const pins: RememberedPins = { positions: new Map([["domain:orders", { x: 1, y: 2 }]]), seeds: new Map(), compactTitles: true, fittedAt: { worldPerPx: 1, memberWorldPerPx: 2, areaWidthPx: 1200, areaHeightPx: 800 }, names: [{ minX: 1, minY: 2, maxX: 3, maxY: 4 }] };

    expect(toFlatLayoutRequest(shop, LAYOUT, pins, frame).pins).toEqual(pins);
    expect(toFlatLayoutRequest(shop, LAYOUT, { positions: pins.positions, seeds: pins.seeds, compactTitles: false }, frame).pins).toMatchObject({ fittedAt: null, names: [] });
  });
});

const ANSWER = askFlatLayout(toFlatLayoutRequest(shop, LAYOUT, null, frame));

describe("fromFlatLayoutReply", () => {
  const reply = () => structuredClone(ANSWER);

  it("reads positions in placement order, clusters centred on their domains and the direct item under its own id", () => {
    const wire = reply();
    const layout = fromFlatLayoutReply(wire, shop);

    expect([...layout.positions.keys()]).toEqual([...wire.positions.keys()]);
    expect([...layout.positions.keys()].toSorted()).toEqual(PLACED.toSorted());
    const orders = layout.clusterByDomain.get("domain:orders")!;
    expect(orders.centre).toEqual(layout.positions.get("domain:orders"));
    const direct = orders.items.find((it) => it.direct)!;
    expect(direct).toMatchObject({ id: "domain:orders::direct", domainId: "domain:orders", elementIds: ["element:receipt"] });
    expect(layout.itemAt.get("domain:orders::direct")).toBeDefined();
    expect(layout.positions.has("domain:orders::direct")).toBe(false);
    for (const item of orders.items.filter((it) => !it.direct)) expect(layout.itemAt.get(item.id)).toEqual(layout.positions.get(item.id));
    expect(layout.clusters.map((c) => c.domainId)).toEqual(wire.clusters.map((c) => c.domainId));
    expect(layout.orphanIds).toEqual(["element:loose"]);
    expect(layout.extent).toEqual(wire.extent);
    expect(layout.compactTitles).toBe(wire.compactTitles);
    expect(layout.fittedAt).toEqual(wire.fittedAt);
  });

  it("leaves the reply as it was when the layout it gave is changed", () => {
    const wire = reply();
    const layout = fromFlatLayoutReply(wire, shop);

    layout.positions.get("domain:orders")!.x += 10;
    (layout.orphanIds as string[]).push("element:other");
    (layout.clusters[0]!.items[0]!.elementIds as string[]).push("element:other");

    expect(wire).toEqual(ANSWER);
  });

  it("gives no fitted scales for a reply without them", () => {
    expect(fromFlatLayoutReply({ ...reply(), fittedAt: null }, shop).fittedAt).toBeUndefined();
  });

  it("refuses a cluster whose domain the reply does not place, as layout-malformed", () => {
    const wire: FlatLayoutReply = { ...reply(), positions: new Map() };

    expect(() => fromFlatLayoutReply(wire, shop)).toThrow(expect.objectContaining({ code: "layout-malformed" }));
  });

  it.each(["capability:invoice", "element:basket", "element:receipt", "element:loose", "project:shop"])("refuses a reply that places no %s it was asked for, as layout-malformed", (id) => {
    const positions = new Map(ANSWER.positions);
    positions.delete(id);

    expect(() => fromFlatLayoutReply({ ...reply(), positions }, shop)).toThrow(expect.objectContaining({ code: "layout-malformed" }));
  });
});
