import { describe, expect, it } from "vitest";

import { decodeFlatLayoutReply, encodeFlatLayoutRequest, type FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";

import cases from "../../../../tests/fixtures/flat-layout-wire-cases.json";
import type { DialCapability, DialDomain, DialModel } from "../dial/dial-shapes";
import type { DirectedDomainFlow } from "../model/containment-tree";
import type { FlatGraphFrame, FlatGraphLayoutTokens, RememberedPins } from "./flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "./flat-layout-request";

const [, framed, pinned] = cases.requests;
const hexOf = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const bytesOf = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

function domain(id: string, capabilityIds: string[], directElementIds: string[]): DialDomain {
  return { id, label: id, capabilityIds, directElementIds, elementCount: directElementIds.length };
}

function capability(id: string, domainId: string, elementIds: string[]): DialCapability {
  return { id, label: id, domainId, elementIds, needsAcross: 0, usedAcross: 0 };
}

/** The shop of the wire cases, as the map's own model holds it: more than the layout reads. */
function shopModel(): DialModel {
  const domains = [domain("domain:orders", ["capability:checkout", "capability:cart"], ["element:receipt"]), domain("domain:billing", ["capability:invoice"], [])];
  // `capability:invoice` is left out on purpose: a capability the model does not describe has no elements.
  const capabilities = [capability("capability:checkout", "domain:orders", ["element:pay-button", "element:card-form"]), capability("capability:cart", "domain:orders", ["element:basket"])];
  const flow = { key: "domain:orders|domain:billing", a: "domain:orders", b: "domain:billing", total: 3, aToB: 3, bToA: 0 } as unknown as DirectedDomainFlow;
  return {
    projectId: "project:shop",
    projectLabel: "Shop",
    domains,
    domainById: new Map(domains.map((d) => [d.id, d])),
    capabilityById: new Map(capabilities.map((c) => [c.id, c])),
    domainOf: new Map(),
    capabilityOf: new Map(),
    flows: [flow],
    flowByKey: new Map([[flow.key, flow]]),
    capabilityDependencies: [{ from: "capability:checkout", to: "capability:invoice", fromDomain: "domain:orders", toDomain: "domain:billing" }],
    capabilityRelates: [],
    orphanIds: ["note:loose"],
    dependents: new Map(),
  };
}

const titlesOf = (entries: (string | number)[][]) => new Map(entries.map(([id, halfWidthPx, topPx, bottomPx]) => [id as string, { halfWidthPx: halfWidthPx as number, topPx: topPx as number, bottomPx: bottomPx as number }]));
const pointsOf = (entries: (string | number)[][]) => new Map(entries.map(([id, x, y]) => [id as string, { x: x as number, y: y as number }]));

const frame: FlatGraphFrame = {
  areaPx: framed!.request.frame!.areaPx,
  titles: titlesOf(framed!.request.frame!.titles),
  compactTitles: titlesOf(framed!.request.frame!.compactTitles!),
  capDiscPx: framed!.request.frame!.capDiscPx,
  hubPx: framed!.request.frame!.hubPx,
};
/** A token object carrying a key the layout does not read, which the request leaves out. */
const tokens = { ...framed!.request.tokens, paintOnly: 1 } as unknown as FlatGraphLayoutTokens;

describe("toFlatLayoutRequest", () => {
  it("writes the map's model, frame and tokens as the bytes Rust reads for the same picture", () => {
    const request = toFlatLayoutRequest(shopModel(), framed!.request.order, tokens, null, frame, framed!.request.requestNumber);

    expect(hexOf(encodeFlatLayoutRequest(request).bytes)).toBe(framed!.hex);
  });

  it("carries the session's pins and their fitted scales", () => {
    const wirePins = pinned!.request.pins!;
    const pins: RememberedPins = { positions: pointsOf(wirePins.positions), seeds: pointsOf(wirePins.seeds), compactTitles: wirePins.compactTitles, fittedAt: wirePins.fittedAt as RememberedPins["fittedAt"] };

    const request = toFlatLayoutRequest(shopModel(), pinned!.request.order, tokens, pins, frame, pinned!.request.requestNumber);

    expect(hexOf(encodeFlatLayoutRequest(request).bytes)).toBe(pinned!.hex);
  });

  it("writes pins with no remembered scales as pins without fitted scales", () => {
    const pins: RememberedPins = { positions: new Map(), seeds: new Map(), compactTitles: false };

    expect(toFlatLayoutRequest(shopModel(), framed!.request.order, tokens, pins, frame, 1).pins?.fittedAt).toBeNull();
  });
});

describe("fromFlatLayoutReply", () => {
  const reply = () => decodeFlatLayoutReply(bytesOf(framed!.reply.hex), framed!.ids);
  const request = () => toFlatLayoutRequest(shopModel(), framed!.request.order, tokens, null, frame, framed!.request.requestNumber);

  it("reads positions in placement order, clusters centred on their domains and the direct item under its own id", () => {
    const wire = reply();
    const layout = fromFlatLayoutReply(wire, request());

    expect([...layout.positions.keys()]).toEqual([...wire.positions.keys()]);
    const orders = layout.clusterByDomain.get("domain:orders")!;
    expect(orders.centre).toEqual(layout.positions.get("domain:orders"));
    const direct = orders.items.find((it) => it.direct)!;
    expect(direct).toMatchObject({ id: "domain:orders::direct", domainId: "domain:orders", elementIds: ["element:receipt"] });
    expect(layout.itemAt.get("domain:orders::direct")).toBeDefined();
    expect(layout.positions.has("domain:orders::direct")).toBe(false);
    for (const item of orders.items.filter((it) => !it.direct)) expect(layout.itemAt.get(item.id)).toEqual(layout.positions.get(item.id));
    expect(layout.clusters.map((c) => c.domainId)).toEqual(wire.clusters.map((c) => c.domainId));
    expect(layout.orphanIds).toEqual(wire.orphanIds);
    expect(layout.extent).toEqual(wire.extent);
    expect(layout.compactTitles).toBe(wire.compactTitles);
    expect(layout.fittedAt).toEqual(wire.fittedAt);
  });

  it("leaves the reply as it was when the layout it gave is changed", () => {
    const wire = reply();
    const before = structuredClone(wire);
    const layout = fromFlatLayoutReply(wire, request());

    layout.positions.get("domain:orders")!.x += 10;
    (layout.orphanIds as string[]).push("note:other");
    (layout.clusters[0]!.items[0]!.elementIds as string[]).push("element:other");

    expect(wire).toEqual(before);
  });

  it("gives no fitted scales for a reply without them", () => {
    expect(fromFlatLayoutReply({ ...reply(), fittedAt: null }, request()).fittedAt).toBeUndefined();
  });

  it("refuses a cluster whose domain the reply does not place, as layout-malformed", () => {
    const wire: FlatLayoutReply = { ...reply(), positions: new Map() };

    expect(() => fromFlatLayoutReply(wire, request())).toThrow(expect.objectContaining({ code: "layout-malformed" }));
  });

  it.each(["capability:invoice", "element:basket", "element:receipt", "note:loose", "project:shop"])("refuses a reply that places no %s it was asked for, as layout-malformed", (id) => {
    const wire = reply();
    const positions = new Map(wire.positions);
    positions.delete(id);

    expect(() => fromFlatLayoutReply({ ...wire, positions }, request())).toThrow(expect.objectContaining({ code: "layout-malformed" }));
  });
});
