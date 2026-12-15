import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { decodeFlatLayoutReply, encodeFlatLayoutRequest, type FlatLayoutRequest, type FlatLayoutWireModel } from "@/shared/lib/open-vault/flat-layout-wire";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import {
  bothLayouts,
  derivationModel,
  expectSamePicture,
  FACE,
  frameOf,
  modelOf,
  PARITY_TOKENS,
  parityOf,
  storefrontModel,
  synthModel,
  TIGHT_LARGEST,
  TIGHT_P95,
} from "@/tests/helpers/flat-layout-parity";

import { askLayoutProgramSync } from "../../../../scripts/design/look/layout-program.mjs";
import type { DialModel } from "../dial/dial-shapes";
import { circularDomainOrder } from "../dial/order";
import type { FlatGraphFrame, FlatGraphTitle } from "./flat-graph-shapes";
import { fromFlatLayoutReply } from "./flat-layout-request";
import { layoutFlatGraph } from "./drained-layout.fixture";
import { claimFlatGraphFolder, flatGraphPins, settleFlatGraph } from "./scene";

/**
 * The Rust layout against the TypeScript layout it replaces, on the inputs the map sends today:
 * this repository's frozen vault, the storefront sample, a generated folder of 2,000 files, a
 * pinned rebuild and four `/sample` frames, at the goldens' tight bound
 * (`tests/helpers/flat-layout-parity.ts`); a case over it is a divergence to find, never a bound
 * to loosen. `flat-layout-parity-sweep.test.ts` sweeps a coarse grid of areas and locales, and
 * `flat-layout-parity-sweep.perf.test.ts` a dense one on request.
 */
const ROOT = process.cwd();
/** Map areas the size of the window the map's stills are taken at, and of a phone. */
const DESKTOP_AREA = { width: 1512, height: 982 };
const PHONE_AREA = { width: 390, height: 844 };

/**
 * Requests the `/sample` writer sent for the storefront sample at four English window sizes, with
 * title widths as Chromium measured them. Each frame keeps its request bytes (`*.request.bin`, what
 * Rust reads), the same request as JSON with Maps as entry arrays, and the TypeScript layout's
 * reply in Node, which the Rust goldens (`src-tauri/crates/map-layout/tests/golden_layout.rs`,
 * `the_sample_at_*`) compare against.
 */
const SAMPLE_FRAMES = ["en-1366x768", "en-1024x768", "en-1470x956", "en-768x1024"] as const;
const SAMPLE_FRAMES_DIR = join(ROOT, "tests/fixtures/flat-layout-sample-frames");

type Entries<T> = [string, T][];
interface SampleFrameFixture {
  request: Omit<FlatLayoutRequest, "frame" | "pins"> & {
    frame: { areaPx: { width: number; height: number }; titles: Entries<FlatGraphTitle>; compactTitles: Entries<FlatGraphTitle>; capDiscPx: number; hubPx: number };
    pins: null;
  };
  typescript: { positions: [string, number, number][] };
}

/** A dial model holding only what a layout request carries; labels are the ids. O(D + C + flows). */
function dialModelOfRequest(model: FlatLayoutWireModel): DialModel {
  const domainOf = new Map<string, string>();
  const domains = model.domains.map((d) => {
    for (const id of d.capabilityIds) domainOf.set(id, d.id);
    return { id: d.id, label: d.id, capabilityIds: [...d.capabilityIds], directElementIds: [...d.directElementIds], elementCount: d.directElementIds.length };
  });
  const capabilities = model.capabilities.map((c) => ({ id: c.id, label: c.id, domainId: domainOf.get(c.id) ?? "", elementIds: [...c.elementIds], needsAcross: 0, usedAcross: 0 }));
  const flows = model.flows.map((f) => ({ key: `${f.a}|${f.b}`, a: f.a, b: f.b, ab: f.total, ba: 0, total: f.total, relatesOnly: false }));
  return {
    projectId: model.projectId,
    projectLabel: model.projectId ?? "",
    domains,
    domainById: new Map(domains.map((d) => [d.id, d])),
    capabilityById: new Map(capabilities.map((c) => [c.id, c])),
    domainOf,
    capabilityOf: new Map(capabilities.map((c) => [c.id, c.domainId])),
    flows,
    flowByKey: new Map(flows.map((f) => [f.key, f])),
    capabilityDependencies: [...model.capabilityDependencies],
    capabilityRelates: [],
    orphanIds: [...model.orphanIds],
    dependents: new Map(),
  };
}

describe("the Rust layout places the /sample frames where the TypeScript layout does", () => {
  it.each(SAMPLE_FRAMES)("the storefront sample at %s", (name) => {
    const bytes = new Uint8Array(readFileSync(join(SAMPLE_FRAMES_DIR, `${name}.request.bin`)));
    const { request, typescript: stored } = JSON.parse(readFileSync(join(SAMPLE_FRAMES_DIR, `${name}.json`), "utf8")) as SampleFrameFixture;
    const f = request.frame;
    const frame: FlatGraphFrame = { areaPx: f.areaPx, titles: new Map(f.titles), compactTitles: new Map(f.compactTitles), capDiscPx: f.capDiscPx, hubPx: f.hubPx };
    const framed = { ...request, frame };
    const encoded = encodeFlatLayoutRequest(framed);
    expect(encoded.bytes, `${name}: the JSON is the stored request`).toEqual(bytes);

    const typescript = layoutFlatGraph(dialModelOfRequest(request.model), request.order, request.tokens, null, frame);
    const kept = parityOf(typescript, { ...typescript, positions: new Map(stored.positions.map(([id, x, y]) => [id, { x, y }])) });
    expect(kept.p95, `${name}: the stored TypeScript reply the Rust golden reads is today's`).toBeLessThanOrEqual(TIGHT_P95);
    expect(kept.largest, `${name}: the stored TypeScript reply the Rust golden reads is today's`).toBeLessThanOrEqual(TIGHT_LARGEST);

    const reply = decodeFlatLayoutReply(askLayoutProgramSync(bytes), encoded.ids);
    expect(reply.outcome, "Rust answered with the seeded placement").toBe("settled");
    expectSamePicture(name, typescript, fromFlatLayoutReply(reply, framed));
  });
});

describe("the Rust layout places today's inputs where the TypeScript layout does", () => {
  const repo = derivationModel(frozenVaultDerivation());

  it.each([
    ["this repository's vault at the desktop area", DESKTOP_AREA],
    ["this repository's vault at the phone area", PHONE_AREA],
  ] as const)("%s", (name, area) => {
    const { typescript, rust } = bothLayouts(repo, frameOf(repo, area), null);
    expectSamePicture(name, typescript, rust);
  });

  it("the storefront sample at the desktop area", () => {
    const model = storefrontModel();
    const { typescript, rust } = bothLayouts(model, frameOf(model, DESKTOP_AREA), null);
    expectSamePicture("storefront", typescript, rust);
  });

  it("a generated folder of 2,000 files at the desktop area", async () => {
    const model = await synthModel(2000);
    const { typescript, rust } = bothLayouts(model, frameOf(model, DESKTOP_AREA), null);
    expectSamePicture("synth 2,000", typescript, rust);
  });

  it("a pinned rebuild: one domain seeded after a capability joins it, then the unchanged refit", () => {
    const first = repo;
    const fullest = first.domains.toSorted((a, b) => b.capabilityIds.length - a.capabilityIds.length)[0]!;
    const derivation = frozenVaultDerivation();
    const added = "capability:parity-added-capability";
    const changed = modelOf(
      [...derivation.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.title ?? n.id })), { id: added, kind: "capability", label: "Added capability" }],
      [...derivation.edges.map((e) => ({ source: e.from, target: e.to, type: e.type })), { source: fullest.id, target: added, type: "contains" }],
    );
    const frame = frameOf(changed, DESKTOP_AREA);

    claimFlatGraphFolder("flat-layout-parity");
    settleFlatGraph(first, layoutFlatGraph(first, circularDomainOrder(first, null).order, PARITY_TOKENS.layout, null, frameOf(first, DESKTOP_AREA)), "settled", FACE);
    const seeded = flatGraphPins(changed, FACE)!;
    expect(seeded.seeds.size, "adding a capability seeds its domain").toBe(1);
    const once = bothLayouts(changed, frame, seeded);
    expectSamePicture("pinned, seeded", once.typescript, once.rust);

    settleFlatGraph(changed, once.typescript, "settled", FACE);
    const refit = flatGraphPins(changed, FACE)!;
    expect(refit.fittedAt, "an unchanged rebuild refits at the remembered scales").toBeTruthy();
    const again = bothLayouts(changed, frame, refit);
    expectSamePicture("pinned, refit", again.typescript, again.rust);
  });
});
