import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";
import { fromFlatLayoutReply } from "./flat-layout-request";
import { layOutFlatGraph } from "../../../../tests/helpers/flat-layout";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "../../../../tests/helpers/map-model";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { VaultOntologyDerivation } from "@/entities/docs-vault";
import { buildConnections, groupConnectionsByRole } from "@/entities/knowledge-graph";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";

import { readDomainUsage } from "../model/domain-usage";
import type { DialLabels, DialModel, DialScene } from "../dial/dial-shapes";
import { cachedGraphAttention, inkUnder, resolveGraphAttention } from "./attention";
import { capabilityDiscRadiusPx, crowdShare, graphDiscRadiusPx, ORPHAN_ROOM, zoomGrowth } from "./marks";
import { capabilityLinePaths, lineClearancePx, openedElements } from "./open";
import { admittedNames, nameBlockClear, nameBlockDraws, nameBlockEnd, selectedDiscRadius } from "./names";
import { leaderSegment, linePolylines, linesCross, segmentCrossesBox } from "./names/lit-lines";
import { admit } from "./names/admit";
import { candidates, degreeOf } from "./names/candidates";
import { type NameInput, type PlacedName } from "./names/placed-name";
import { chooseSide, ROW_SIDES } from "./names/sides";
import { domainTitleBlocks, hubBlockOf, hubBlockReachPx, reachText } from "./names/titles";
import { stepScale, worldBox, zoomStep } from "./names/zoom-step";
import { claimFlatGraphFolder, flatGraphPins, flatGraphScene, settleFlatGraph } from "./scene";
import { resolveFlatGraphTokens } from "./tokens";
import type { FittedLayout, FlatGraphFrame, FlatGraphLayout, FlatGraphLayoutTokens, RememberedPins } from "./flat-graph-shapes";
import { computeEffectiveCameraScaleMin } from "../ui/camera/target/zoom-range";
import { storefrontOntology } from "@/tests/helpers/ontology-through-rust";

const STOREFRONT = await storefrontOntology();

const KINDS = new Set(["project", "domain", "capability", "element"]);
type Node = { id: string; kind: string; title?: string };
type Edge = { from: string; to: string; type: string };

function treeInputOf(nodes: readonly Node[], edges: readonly Edge[]): { treeNodes: MapConcept[]; treeEdges: MapRelation[] } {
  const treeNodes: MapConcept[] = nodes
    .filter((n) => KINDS.has(n.kind))
    .map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as MapConcept["kind"] }));
  const treeEdges: MapRelation[] = edges.map((e) => ({
    source: e.from,
    target: e.to,
    relationType: e.type,
  }));
  return { treeNodes, treeEdges };
}

function modelOf(nodes: readonly Node[], edges: readonly Edge[]): DialModel {
  const { treeNodes, treeEdges } = treeInputOf(nodes, edges);
  return mapModelOf(treeNodes, treeEdges);
}

/** The repository's own vault, frozen so these verdicts move with the map's code only, and the bundled storefront sample. */
const DOGFOOD = frozenVaultDerivation();


function vaultModel(d: VaultOntologyDerivation): DialModel {
  return modelOf(d.nodes as Node[], d.edges as Edge[]);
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
const VAULTS = [
  ["dogfood", vaultModel(DOGFOOD)],
  ["storefront", vaultModel(STOREFRONT)],
] as const;

/** Each vault's concept titles, as the map names them. */
const TITLES = new Map([DOGFOOD, STOREFRONT].flatMap((d) => (d.nodes as Node[]).flatMap((n) => (n.title ? [[n.id, n.title] as const] : []))));

/** The layout the map draws, from the app's Rust code (`site-data layout`). */
function placedLayout(model: DialModel, tokens: FlatGraphLayoutTokens, pins: RememberedPins | null, frame: FlatGraphFrame | null = null): FittedLayout {
  return layOutFlatGraph(model, tokens, pins, frame);
}

/** The scene the map draws, its domains in the content's own circular order. */
function placedScene(model: DialModel, tokens: FlatGraphLayoutTokens, pins: RememberedPins | null, frame: FlatGraphFrame | null = null): DialScene {
  const { order } = model;
  return flatGraphScene(order, tokens, placedLayout(model, tokens, pins, frame));
}

function layoutOf(model: DialModel): FlatGraphLayout {
  return placedLayout(model, TOKENS.layout, null);
}

const LABELS: DialLabels = {
  units: (c, e) => `${c} capabilities · ${e} elements`,
  stale: (n) => `${n} stale`,
  orphans: (n) => `${n} unplaced`,
  more: (n) => `+${n}`,
  reading: () => "",
  settling: () => "",
  linksShown: () => "",
};
const measure = (text: string, font: string) => text.length * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12) * 0.6;

function namesAt(model: DialModel, layout: FlatGraphLayout, scale: number, focusId: string | null, agentFocusId: string | null = null, elementSpacingPx = TOKENS.paint.elementNameSpacingPx * 2, elementLabel: (id: string) => string | null = (id) => id) {
  const attention = cachedGraphAttention(model, focusId, focusId !== null);
  return admittedNames({
    model, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
    elementLabel, staleByDomain: null, lit: attention.lit, focusId: attention.focusId, attentionKey: attention.key, agentFocusId,
    selected: attention.selected, named: attention.named, reach: attention.reach, lines: attention.lines,
    discRadius: () => 4, elementSpacingPx, hubCaption: null,
  });
}

/** A selected capability's fan as `namesAt` admits it: each fanned element's anchor in world units. */
function fanAnchors(model: DialModel, layout: FlatGraphLayout, scale: number, focusId: string): Map<string, { x: number; y: number }> {
  const t = TOKENS.paint;
  const step = stepScale(zoomStep(scale, t.zoomStepsPerOctave), t.zoomStepsPerOctave);
  const fan = openedElements(model, layout, focusId, t, selectedDiscRadius(4, t, 1), step, 1);
  const centre = fan ? layout.positions.get(fan.capabilityId)! : null;
  return new Map([...(fan?.offsets ?? [])].map(([id, o]) => [id, { x: centre!.x + o.x / step, y: centre!.y + o.y / step }]));
}

function overlapping(names: readonly PlacedName[], layout: FlatGraphLayout, scale: number, fanned: ReadonlyMap<string, { x: number; y: number }> = new Map()): string[] {
  const pad = TOKENS.paint.namePadPx;
  const boxes = names.map((n) => {
    const at = fanned.get(n.id) ?? layout.positions.get(n.id) ?? { x: 0, y: 0 };
    const x = at.x * scale;
    const y = at.y * scale;
    return { id: `${n.role}:${n.id}`, minX: x + n.box.minX + pad, maxX: x + n.box.maxX - pad, minY: y + n.box.minY + pad, maxY: y + n.box.maxY - pad };
  });
  const hits: string[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (a.minX < b.maxX - 0.5 && b.minX < a.maxX - 0.5 && a.minY < b.maxY - 0.5 && b.minY < a.maxY - 0.5) hits.push(`${a.id} × ${b.id}`);
    }
  }
  return hits;
}

describe("flat graph tokens", () => {
  it("refuses a missing token by name", () => {
    const values = cssValues();
    values.delete("--map-graph-cap-spacing");
    expect(() => resolveFlatGraphTokens((v) => values.get(v) ?? "")).toThrow(/--map-graph-cap-spacing/);
  });
});

describe.each(VAULTS)("names and captions on the laid out map: %s", (_, model) => {
  const layout = layoutOf(model);

  it("rests every caption but the focused domain's when the name rows alone show a larger picture, and keeps that choice through a pinned rebuild", () => {
    const input = { model, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif" };
    const frame = (area: { width: number; height: number }): FlatGraphFrame => ({
      areaPx: area, titles: domainTitleBlocks(input), compactTitles: domainTitleBlocks(input, "name"), capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: 0,
    });
    const captions = (l: FlatGraphLayout, scale: number, focusId: string | null) => namesAt(model, l, scale, focusId).names.filter((n) => n.role === "units").map((n) => n.id);
    const roomy = placedLayout(model, TOKENS.layout, null, frame({ width: 6000, height: 4000 }));
    expect(roomy.compactTitles).toBe(false);
    expect(captions(roomy, 1, null).length).toBe(model.domains.length);

    const widthOf = (l: FlatGraphLayout) => l.extent.maxX - l.extent.minX;
    const fits = [{ width: 1100, height: 650 }, { width: 900, height: 540 }, { width: 760, height: 460 }].map((area) => {
      const tight = frame(area);
      return { tight, compact: placedLayout(model, TOKENS.layout, null, tight), full: placedLayout(model, TOKENS.layout, null, { ...tight, compactTitles: undefined }) };
    });
    const won = fits.find((f) => f.compact.compactTitles && widthOf(f.compact) < widthOf(f.full));
    expect(won, "some laptop-sized area rests the captions for a larger picture").toBeDefined();
    const { tight, compact } = won!;
    const scale = Math.min(1, tight.areaPx!.width / widthOf(compact), tight.areaPx!.height / (compact.extent.maxY - compact.extent.minY));
    expect(captions(compact, scale, null)).toEqual([]);
    // A focused domain shows the caption it would show were no caption resting.
    const shown = model.domains.map((d) => d.id).filter((id) => captions({ ...compact, compactTitles: false }, scale, id).includes(id));
    expect(shown.length, "some domain shows its caption when focused").toBeGreaterThan(0);
    for (const d of model.domains) expect(captions(compact, scale, d.id), d.id).toEqual(shown.includes(d.id) ? [d.id] : []);

    claimFlatGraphFolder("captions-rest");
    settleFlatGraph("captions-rest", model, compact, "settled", "sans-serif");
    const rebuilt = placedLayout(model, TOKENS.layout, flatGraphPins("captions-rest", model, "sans-serif"), tight);
    claimFlatGraphFolder("captions-rest-done");
    expect(rebuilt.compactTitles, "a pinned rebuild keeps the captions resting").toBe(true);
    expect(captions(rebuilt, scale, null)).toEqual([]);
  });

  it("admits names without overlap at rest and under a focus", () => {
    for (const scale of [0.5, 1, 2]) expect(overlapping(namesAt(model, layout, scale, null).names, layout, scale)).toEqual([]);
    const cap = layout.clusters[0]!.items.find((it) => !it.direct)!.id;
    const focused = namesAt(model, layout, 1, cap);
    expect(focused.ids.has(cap)).toBe(true);
    expect(overlapping(focused.names, layout, 1)).toEqual([]);
  });

  it("keeps every name it admits beside a selected capability, lit or in a context lens, off every disc not its own at both ends of its zoom step", () => {
    const t = TOKENS.paint;
    const pad = t.namePadPx;
    const discIds = [model.projectId, ...layout.clusters.flatMap((c) => [c.domainId, ...c.items.filter((it) => !it.direct).map((it) => it.id)]), ...layout.orphanIds]
      .filter((id): id is string => id !== null && layout.positions.has(id));
    const over: string[] = [];
    for (const step of [-4, -2, 0, 2]) {
      for (const end of [-0.499, 0.499]) {
        const scale = 2 ** ((step + end) / t.zoomStepsPerOctave);
        for (const cap of model.capabilityById.values()) {
          if (!layout.positions.has(cap.id)) continue;
          const attention = cachedGraphAttention(model, cap.id, true);
          const radius = (id: string) => (id === cap.id ? selectedDiscRadius(4, t, 1) : 4);
          for (const lens of [false, true]) {
            const admitted = admittedNames({
              model, layout, tokens: t, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
              elementLabel: (id) => id, staleByDomain: null, lit: lens ? null : attention.lit, focusId: cap.id,
              attentionKey: `${attention.key}|${lens}`, agentFocusId: null, openStarId: cap.id, selected: true, named: attention.named,
              reach: attention.reach, lines: lens ? [] : attention.lines, discRadius: () => 4, elementSpacingPx: 0, hubCaption: null,
            });
            for (const n of admitted.names) {
              if (n.role !== "capability" || attention.named.has(n.id)) continue;
              const at = layout.positions.get(n.id)!;
              for (const id of discIds) {
                if (id === n.id) continue;
                const p = layout.positions.get(id)!;
                const dx = Math.max(at.x * scale + n.box.minX + pad - p.x * scale, 0, p.x * scale - (at.x * scale + n.box.maxX - pad));
                const dy = Math.max(at.y * scale + n.box.minY + pad - p.y * scale, 0, p.y * scale - (at.y * scale + n.box.maxY - pad));
                const air = Math.hypot(dx, dy) - radius(id);
                if (air < 0) over.push(`${n.id} over ${id} by ${(-air).toFixed(1)} px at ${scale.toFixed(3)} beside ${cap.id}${lens ? " in a lens" : ""}`);
              }
            }
          }
        }
      }
    }
    expect(over.length, over.slice(0, 8).join("; ")).toBe(0);
  });

  it.each([1, 1.14])("keeps every domain name off every disc not its own at every zoom the camera reaches, down to its floor, its text set %sx as wide", (wide) => {
    const t = TOKENS.paint;
    const css = cssValues();
    const pad = t.namePadPx;
    const measureWide = (text: string, font: string) => measure(text, font) * wide;
    const input = { model, tokens: t, labels: LABELS, measureText: measureWide, fontFamily: `sans-serif ${wide}` };
    const over: string[] = [];
    for (const area of [{ width: 1216, height: 760 }, { width: 1856, height: 1040 }]) {
      const fitted = placedLayout(model, TOKENS.layout, null, {
        areaPx: area, titles: domainTitleBlocks(input), compactTitles: domainTitleBlocks(input, "name"), capDiscPx: t.capDiscMaxPx, hubPx: hubBlockReachPx({ model, tokens: t }),
      });
      const e = fitted.extent;
      const entry = Math.min(area.width / (e.maxX - e.minX), area.height / (e.maxY - e.minY)) * Number(css.get("--map-overview-entry-ratio"));
      const floor = computeEffectiveCameraScaleMin(entry, Number(css.get("--map-camera-min-zoom-ratio")), 0, true);
      const discIds = [model.projectId, ...fitted.clusters.flatMap((c) => [c.domainId, ...c.items.filter((it) => !it.direct).map((it) => it.id)]), ...fitted.orphanIds]
        .filter((id): id is string => id !== null && fitted.positions.has(id));
      // From the floor up an octave, in eighths: every zoom step the camera reaches from the floor, both ends.
      for (let k = 0; k <= 8; k += 1) {
        const scale = floor * 2 ** (k / 8);
        const growth = zoomGrowth(scale / entry, t);
        const radius = (id: string) => (id === model.projectId ? graphDiscRadiusPx("project", 0, t, growth) : model.domainById.has(id) ? graphDiscRadiusPx("domain", 0, t, growth)
          : capabilityDiscRadiusPx(fitted, model.domainOf.get(id) ?? ORPHAN_ROOM, model.capabilityById.get(id)?.elementIds.length ?? 0, t, scale, growth));
        const admitted = admittedNames({
          model, layout: fitted, tokens: t, labels: LABELS, measureText: measureWide, fontFamily: `sans-serif ${wide}`, scale, growth,
          elementLabel: (id) => id, staleByDomain: null, lit: null, focusId: null, attentionKey: "rest", agentFocusId: null, selected: false,
          named: new Set(), reach: null, lines: [], discRadius: radius, elementSpacingPx: 0, hubCaption: null, zoomFloorScale: floor,
        });
        for (const n of admitted.names) {
          if (n.role !== "domain") continue;
          const at = fitted.positions.get(n.id)!;
          for (const id of discIds) {
            if (id === n.id) continue;
            const p = fitted.positions.get(id)!;
            const dx = Math.max((at.x - p.x) * scale + n.box.minX + pad, 0, (p.x - at.x) * scale - n.box.maxX + pad);
            const dy = Math.max((at.y - p.y) * scale + n.box.minY + pad, 0, (p.y - at.y) * scale - n.box.maxY + pad);
            const air = Math.hypot(dx, dy) - radius(id);
            if (air < 0) over.push(`${n.id} over ${id} by ${(-air).toFixed(1)} px at ${(scale / entry).toFixed(2)} of the ${area.width}x${area.height} entry`);
          }
        }
      }
    }
    expect(over.length, over.slice(0, 8).join("; ")).toBe(0);
  });

  it.each([1, 1.15])("keeps a selected capability's own name off every disc not its own at both ends of its zoom step, its text set %sx as wide", (wide) => {
    const t = TOKENS.paint;
    const pad = t.namePadPx;
    const measureWide = (text: string, font: string) => measure(text, font) * wide;
    const discIds = [model.projectId, ...layout.clusters.flatMap((c) => [c.domainId, ...c.items.filter((it) => !it.direct).map((it) => it.id)]), ...layout.orphanIds]
      .filter((id): id is string => id !== null && layout.positions.has(id));
    const over: string[] = [];
    for (const step of [-2, 0, 2]) {
      for (const end of [-0.499, 0.499]) {
        const scale = 2 ** ((step + end) / t.zoomStepsPerOctave);
        for (const cap of model.capabilityById.values()) {
          if (!layout.positions.has(cap.id)) continue;
          const attention = cachedGraphAttention(model, cap.id, true);
          const admitted = admittedNames({
            model, layout, tokens: t, labels: LABELS, measureText: measureWide, fontFamily: `sans-serif ${wide}`, scale, growth: 1,
            elementLabel: (id) => id, staleByDomain: null, lit: attention.lit, focusId: cap.id, attentionKey: attention.key, agentFocusId: null,
            openStarId: cap.id, selected: true, named: attention.named, reach: attention.reach, lines: attention.lines,
            discRadius: () => 4, elementSpacingPx: 0, hubCaption: null,
          });
          const at = layout.positions.get(cap.id)!;
          for (const n of admitted.names) {
            if (n.id !== cap.id) continue;
            for (const id of discIds) {
              if (id === cap.id) continue;
              const p = layout.positions.get(id)!;
              const dx = Math.max((at.x - p.x) * scale + n.box.minX + pad, 0, (p.x - at.x) * scale - n.box.maxX + pad);
              const dy = Math.max((at.y - p.y) * scale + n.box.minY + pad, 0, (p.y - at.y) * scale - n.box.maxY + pad);
              const air = Math.hypot(dx, dy) - 4;
              if (air < 0) over.push(`${n.role} of ${cap.id} over ${id} by ${(-air).toFixed(1)} px at ${scale.toFixed(3)}`);
            }
          }
        }
      }
    }
    expect(over.length, over.slice(0, 8).join("; ")).toBe(0);
  });

  it("always names the concept an agent is working on, even an element too dense to name", () => {
    const element = layout.clusters.flatMap((c) => c.items.flatMap((it) => it.elementIds))[0]!;
    const admitted = namesAt(model, layout, 0.5, null, element, 0);
    expect(admitted.ids.has(element)).toBe(true);
    expect(namesAt(model, layout, 0.5, null, null, 0).ids.has(element)).toBe(false);
  });

  it("names the agent's element while a domain is pointed at", () => {
    const elements = layout.clusters.flatMap((c) => c.items.flatMap((it) => it.elementIds));
    const unnamed = [...model.domainById.keys()].flatMap((domain) => {
      const attention = cachedGraphAttention(model, domain, false);
      return elements.filter((element) => !admittedNames({
        model, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale: 0.5, growth: 1,
        elementLabel: (id) => id, staleByDomain: null, lit: attention.lit, focusId: domain, attentionKey: attention.key, agentFocusId: element,
        selected: false, named: attention.named, reach: attention.reach, lines: attention.lines, discRadius: () => 4, elementSpacingPx: 0, hubCaption: null,
      }).ids.has(element)).map((element) => `${element} under ${domain}`);
    });
    expect(unnamed).toEqual([]);
  });

  it("keeps every capability name off the project's caption row", () => {
    const perOctave = TOKENS.paint.zoomStepsPerOctave;
    const caption = "Evidence not measured for this project yet";
    for (let step = -10; step <= 4; step += 1) {
      const scale = 2 ** (step / perOctave);
      const attention = cachedGraphAttention(model, null, false);
      const names = admittedNames({
        model, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
        elementLabel: (id) => id, staleByDomain: null, lit: attention.lit, focusId: null, attentionKey: attention.key, agentFocusId: null,
        selected: false, named: attention.named, reach: null, lines: attention.lines, discRadius: () => 4,
        elementSpacingPx: 0, hubCaption: caption,
      }).names.filter((n) => n.role !== "element");
      const hub = layout.positions.get(model.projectId!)!;
      const half = measure(caption, `${TOKENS.paint.captionPx}px`) / 2;
      const rowY = 4 + TOKENS.paint.nameGapPx + TOKENS.paint.captionPx / 2;
      const onRow = names.filter((n) => n.role === "capability").filter((n) => {
        const at = layout.positions.get(n.id)!;
        const x = (at.x - hub.x) * scale;
        const y = (at.y - hub.y) * scale;
        return x + n.box.minX < half && x + n.box.maxX > -half && y + n.box.minY < rowY + TOKENS.paint.captionPx / 2 && y + n.box.maxY > rowY - TOKENS.paint.captionPx / 2;
      });
      expect(onRow.map((n) => n.text), `names on the caption row at ${scale}`).toEqual([]);
    }
  });

  it("keeps a resting name through every zoom step in, but for one a domain title passes over", () => {
    const steps = Array.from({ length: 13 }, (_, k) => 2 ** ((k - 8) / TOKENS.paint.zoomStepsPerOctave)).map((s) => namesAt(model, layout, s, null).ids);
    const lost = steps.flatMap((ids, k) => (k === 0 ? [] : [...steps[k - 1]!].filter((id) => !ids.has(id)).map((id) => `${id} at step ${k - 8}`)));
    // Measured: storefront loses checkout at step -4, where its dot passes under its domain's title; dogfood loses none.
    expect(lost.length, lost.join(", ")).toBeLessThanOrEqual(1);
  });
});

describe("attention and discs", () => {
  const model = VAULTS[1][1];

  it("lights a capability's domain and reach and sinks the rest", () => {
    const cap = [...model.capabilityById.keys()].sort()[0]!;
    const attention = cachedGraphAttention(model, cap, true);
    const domain = model.capabilityById.get(cap)!.domainId;
    expect(attention.lit?.has(cap)).toBe(true);
    expect(attention.lit?.has(domain)).toBe(true);
    const outside = model.domains.find((d) => !attention.lit?.has(d.id))!;
    expect(inkUnder(attention, outside.id, TOKENS.paint.sinkInk)).toBe(TOKENS.paint.sinkInk);
    expect(inkUnder(attention, cap, TOKENS.paint.sinkInk)).toBe(1);
  });

  it.each(VAULTS)("names a pointed %s capability's element only once its dot stands clear of the capability's disc", (_name, model) => {
    const layout = layoutOf(model);
    const t = TOKENS.paint;
    let hidden = 0;
    let named = 0;
    for (const cap of model.capabilityById.values()) {
      if (!layout.positions.has(cap.id)) continue;
      const pointed = cachedGraphAttention(model, cap.id, false);
      for (const scale of [0.35, 0.7, 1.4, 2.8]) {
        const ids = admittedNames({
          model, layout, tokens: t, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
          elementLabel: (id) => id, staleByDomain: null, lit: pointed.lit, focusId: cap.id, attentionKey: pointed.key, agentFocusId: null,
          selected: false, named: pointed.named, reach: pointed.reach, lines: pointed.lines, discRadius: () => 4, elementSpacingPx: 0, hubCaption: null,
        }).ids;
        const owner = layout.positions.get(cap.id)!;
        for (const id of cap.elementIds) {
          const at = layout.positions.get(id);
          if (!at) continue;
          const clearPx = Math.hypot(at.x - owner.x, at.y - owner.y) * stepScale(zoomStep(scale, t.zoomStepsPerOctave), t.zoomStepsPerOctave) - (4 + 4 + t.nameGapPx);
          if (clearPx < 0) hidden += 1;
          if (ids.has(id)) named += 1;
          if (ids.has(id)) expect(clearPx, `${id} under ${cap.id} at ${scale}`).toBeGreaterThanOrEqual(0);
        }
      }
    }
    expect(hidden, "some element dot sits against its pointed capability at the overview").toBeGreaterThan(0);
    expect(named, "elements are named once they stand clear").toBeGreaterThan(0);
  });

  it("keeps the name of a selection's far-end element that sits beside another capability's disc", () => {
    const model = VAULTS[0][1];
    const layout = layoutOf(model);
    const t = TOKENS.paint;
    const scale = stepScale(zoomStep(0.35, t.zoomStepsPerOctave), t.zoomStepsPerOctave);
    let farEndsBesideTheirDisc = 0;
    for (const cap of model.capabilityById.values()) {
      if (!layout.positions.has(cap.id)) continue;
      const lit = cachedGraphAttention(model, cap.id, true).lit!;
      for (const id of namesAt(model, layout, scale, cap.id).ids) {
        const ownerId = model.capabilityOf.get(id);
        const at = layout.positions.get(id);
        const far = ownerId === undefined || ownerId === cap.id ? undefined : layout.positions.get(ownerId);
        if (lit.has(id) && at && far && Math.hypot(at.x - far.x, at.y - far.y) * scale < 4 + 4 + t.nameGapPx) farEndsBesideTheirDisc += 1;
      }
    }
    expect(farEndsBesideTheirDisc).toBeGreaterThan(0);
  });

  it("names at rest at most two capabilities of a star while its discs are folded, and more once they stand apart", () => {
    const domains = ["north", "south", "east", "west", "inner", "outer"];
    const capabilities = domains.flatMap((d) => Array.from({ length: 30 }, (_, c) => `${d}-${c}`));
    const dense = modelOf(
      [{ id: "p", kind: "project" }, ...domains.map((id) => ({ id, kind: "domain" })), ...capabilities.map((id) => ({ id, kind: "capability" }))],
      [...domains.map((d) => ({ from: "p", to: d, type: "contains" })), ...capabilities.map((id) => ({ from: id.split("-")[0]!, to: id, type: "contains" }))],
    );
    const input = { model: dense, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif" };
    const layout = placedLayout(dense, TOKENS.layout, null, {
      areaPx: { width: 1000, height: 640 }, titles: domainTitleBlocks(input), compactTitles: domainTitleBlocks(input, "name"), capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: 0,
    });
    const perOctave = TOKENS.paint.zoomStepsPerOctave;
    const namedIn = (domainId: string, ids: ReadonlySet<string>) => capabilities.filter((id) => id.startsWith(`${domainId}-`) && ids.has(id)).length;
    let foldedStars = 0;
    let openNames = 0;
    let before: ReadonlySet<string> = new Set();
    const lost: string[] = [];
    for (let step = -14; step <= 12; step += 1) {
      const admission = namesAt(dense, layout, 2 ** (step / perOctave), null);
      const ids = admission.ids;
      for (const edge of [-0.45, 0.45]) expect(overlapping(admission.names, layout, 2 ** ((step + edge) / perOctave)).filter((pair) => pair.includes("capability:")), `step ${step} at ${edge}`).toEqual([]);
      lost.push(...[...before].filter((id) => !ids.has(id)).map((id) => `${id} at ${step}`));
      before = ids;
      for (const domainId of domains) {
        if (crowdShare(layout, domainId, TOKENS.paint, 2 ** ((step - 0.5) / perOctave), 1) === 1) openNames = Math.max(openNames, namedIn(domainId, ids));
        else {
          foldedStars += 1;
          expect(namedIn(domainId, ids), `${domainId} at step ${step}`).toBeLessThanOrEqual(2);
        }
      }
    }
    expect(foldedStars).toBeGreaterThan(0);
    expect(openNames, "an open star names more than the folded budget").toBeGreaterThan(2);
    // Measured: of 180 names one, west-5, loses both sides to a title that crosses its anchor at step -11.
    expect(lost.length, `names lost on zooming in: ${lost.join(", ")}`).toBeLessThanOrEqual(1);
  });

  it("slides no capability of a folded star past a larger one left unnamed, which a step in would keep off its freed row", () => {
    // Low's row is shut: two pins beside and under it, the map's edge right of and above it; half a row
    // down on its left is clear. Big, larger, has no side inside the map. Pin C stands close enough to fold the star.
    const wide = "a name far wider than the whole map ".repeat(4);
    const caps = [["big", wide], ["low", "Low"], ["pin-a", wide], ["pin-b", wide], ["pin-c", wide]] as const;
    const star = modelOf(
      [{ id: "p", kind: "project" }, { id: "d", kind: "domain" }, ...caps.map(([id, title]) => ({ id, kind: "capability", title }))],
      [{ from: "p", to: "d", type: "contains" }, ...caps.map(([id]) => ({ from: "d", to: id, type: "contains" }))],
    );
    const layoutWith = (pinC: { x: number; y: number }): FlatGraphLayout => {
      const positions = new Map([["p", { x: -250, y: 280 }], ["d", { x: -250, y: 150 }], ["big", { x: -150, y: 250 }], ["low", { x: 0, y: 0 }], ["pin-a", { x: -20, y: -6 }], ["pin-b", { x: 6, y: 20 }], ["pin-c", pinC]]);
      const cluster = { domainId: "d", centre: positions.get("d")!, footprint: 100, items: caps.map(([id]) => ({ id, domainId: "d", direct: false, elementIds: [] })) };
      return { positions, itemAt: positions, clusters: [cluster], clusterByDomain: new Map([["d", cluster]]), orphanIds: [], extent: { minX: -300, maxX: 0, minY: 0, maxY: 300 }, compactTitles: false };
    };
    const radius: Record<string, number> = { big: 6, low: 4 };
    const admitAt = (layout: FlatGraphLayout) => admit({
      model: star, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale: 1, growth: 1,
      elementLabel: () => null, staleByDomain: null, lit: null, focusId: null, attentionKey: "rest", agentFocusId: null, selected: false,
      named: new Set(), reach: null, lines: [], discRadius: (id) => radius[id] ?? 2, elementSpacingPx: 0, hubCaption: null,
    }, 0, null, null);
    const lowest = 2 ** (-0.5 / TOKENS.paint.zoomStepsPerOctave);
    const open = layoutWith({ x: 60, y: 60 });
    expect(crowdShare(open, "d", TOKENS.paint, lowest, 1)).toBe(1);
    expect(admitAt(open).ids.has("big")).toBe(false);
    expect(admitAt(open).sides.get("low")).toBe(ROW_SIDES + 3);
    const folded = layoutWith({ x: 8, y: 20 });
    expect(crowdShare(folded, "d", TOKENS.paint, lowest, 1)).toBeLessThan(1);
    expect(admitAt(folded).ids.has("low")).toBe(false);
  });

  it.each(VAULTS)("shrinks the %s capability discs of a crowded domain until no two overlap, and leaves an open star at full size", (_name, model) => {
    const layout = layoutOf(model);
    const stars = layout.clusters.filter((c) => c.items.filter((it) => !it.direct).length >= 2);
    expect(stars.length).toBeGreaterThan(0);
    for (const c of stars) {
      const caps = c.items.filter((it) => !it.direct);
      expect(crowdShare(layout, c.domainId, TOKENS.paint, 100, 1), `${c.domainId} stands open when zoomed far in`).toBe(1);
      const scale = 0.02;
      const share = crowdShare(layout, c.domainId, TOKENS.paint, scale, 1);
      expect(share, `${c.domainId} is crowded at the far overview`).toBeLessThan(1);
      const radius = (elements: number) => graphDiscRadiusPx("capability", elements, TOKENS.paint, 1) * share;
      for (let i = 0; i < caps.length; i += 1) {
        for (let j = i + 1; j < caps.length; j += 1) {
          const a = layout.positions.get(caps[i]!.id)!;
          const b = layout.positions.get(caps[j]!.id)!;
          expect(Math.hypot(a.x - b.x, a.y - b.y) * scale, `${caps[i]!.id} and ${caps[j]!.id} stand apart`).toBeGreaterThan(radius(caps[i]!.elementIds.length) + radius(caps[j]!.elementIds.length));
        }
      }
    }
  });

  it("grows capability discs with the square root of their element count within the token range", () => {
    const r = (m: number) => graphDiscRadiusPx("capability", m, TOKENS.paint, 1);
    expect(r(0)).toBe(TOKENS.paint.capDiscMinPx);
    expect(r(4)).toBeGreaterThan(r(1));
    expect(r(4) - r(0)).toBeCloseTo(2 * (r(1) - r(0)));
    expect(r(10_000)).toBe(TOKENS.paint.capDiscMaxPx);
  });
});

describe("a selected capability's fan", () => {
  const t = TOKENS.paint;
  const selectedPx = selectedDiscRadius(graphDiscRadiusPx("capability", 0, t, 1), t, 1);
  const clearPx = selectedPx + t.selectedRingGapPx + t.selectedRingPx + t.elementDotPx + t.nameGapPx;

  it.each(VAULTS)("opens every %s capability's elements clear of its ring, a name's spacing apart and below its title", (_name, model) => {
    const layout = layoutOf(model);
    let fans = 0;
    for (const cap of model.capabilityById.values()) {
      const fan = openedElements(model, layout, cap.id, t, selectedPx, 0.35, 1);
      if (!fan) continue;
      fans += 1;
      const at = [...fan.offsets.values()];
      expect(at.length, cap.id).toBe(cap.elementIds.filter((id) => layout.positions.has(id)).length);
      for (const p of at) {
        expect(Math.hypot(p.x, p.y), `${cap.id} keeps off the ring`).toBeGreaterThanOrEqual(clearPx - 1e-6);
        expect(Math.atan2(p.x, -p.y) === 0 || Math.abs(Math.atan2(p.x, -p.y)) >= (69 * Math.PI) / 180, `${cap.id} leaves the title's wedge`).toBe(true);
      }
      for (let i = 0; i < at.length; i += 1) {
        for (let j = i + 1; j < at.length; j += 1) expect(Math.hypot(at[i]!.x - at[j]!.x, at[i]!.y - at[j]!.y), `${cap.id} elements ${i} and ${j}`).toBeGreaterThan(t.elementNameSpacingPx * 0.85);
      }
    }
    expect(fans).toBeGreaterThan(3);
  });

  it.each(VAULTS)("slides a %s fan so its dots stand off the lines leaving the capability", (_name, model) => {
    const layout = layoutOf(model);
    const dotPx = Math.max(t.elementDotPx, t.elementOpenMaxPx);
    let fans = 0;
    let onLine = 0;
    for (const cap of model.capabilityById.values()) {
      const fan = openedElements(model, layout, cap.id, t, selectedPx, 0.35, 1);
      const lines = fan ? capabilityLinePaths(model, layout, cap.id, cap.elementIds, t.lineBow) : [];
      if (!fan || lines.length === 0) continue;
      fans += 1;
      if (lineClearancePx(fan.offsets.values(), lines, 0.35) < dotPx + t.lineTaperMaxPx) onLine += 1;
    }
    expect(fans).toBeGreaterThan(10);
    expect(onLine, "fans with a dot on a line").toBeLessThanOrEqual(3);
  });

  it.each(VAULTS)("leaves a %s capability's elements where they are once the zoom shows them apart, and closes without a jump", (_name, model) => {
    const layout = layoutOf(model);
    let widestStepPx = 0;
    let fans = 0;
    for (const cap of model.capabilityById.values()) {
      const centre = layout.positions.get(cap.id);
      if (!centre || cap.elementIds.length < 2) continue;
      fans += 1;
      expect(openedElements(model, layout, cap.id, t, selectedPx, 64, 1), cap.id).toBeNull();
      let before: ReadonlyMap<string, { x: number; y: number }> | null = null;
      // The disc grows with the zoom as the frame grows it, so the fan's radius and spacing move under the sweep.
      for (let k = 0; k <= 400; k += 1) {
        const growth = zoomGrowth(2 ** (k / 50), t);
        const scale = 0.3 * 2 ** (k / 50);
        const fan = openedElements(model, layout, cap.id, t, selectedDiscRadius(graphDiscRadiusPx("capability", 0, t, growth), t, growth), scale, growth);
        const now = new Map(cap.elementIds.filter((id) => layout.positions.has(id)).map((id) => {
          const home = layout.positions.get(id)!;
          return [id, fan?.offsets.get(id) ?? { x: (home.x - centre.x) * scale, y: (home.y - centre.y) * scale }];
        }));
        if (before) for (const [id, p] of now) widestStepPx = Math.max(widestStepPx, Math.hypot(p.x - before.get(id)!.x, p.y - before.get(id)!.y) / Math.max(1, Math.hypot(p.x, p.y) / 40));
        before = now;
      }
    }
    expect(fans).toBeGreaterThan(3);
    // Measured 8.1 px per fiftieth of an octave at most; a fan that jumped along its arc moved 18 to 51 px.
    expect(widestStepPx).toBeLessThan(16);

  });

  it.each(VAULTS)("names a selected %s capability's fanned elements, each on a row of its own with no name over another", (_name, model) => {
    const layout = layoutOf(model);
    let fanned = 0;
    let unnamed = 0;
    for (const cap of model.capabilityById.values()) {
      const anchors = fanAnchors(model, layout, 0.4, cap.id);
      if (anchors.size === 0) continue;
      fanned += anchors.size;
      const admitted = namesAt(model, layout, 0.4, cap.id, null, undefined, (id) => TITLES.get(id) ?? id);
      for (const id of anchors.keys()) if (!admitted.ids.has(id)) unnamed += 1;
      expect(overlapping(admitted.names.filter((n) => n.role === "element" || n.role === "capability"), layout, 0.4, anchors), cap.id).toEqual([]);
    }
    expect(fanned).toBeGreaterThan(40);
    // A row a domain's title or another name already holds stays empty. Measured 4 of 56 and 11 of
    // 54 unnamed; a fan in an arc, its names placed after the lit capabilities', left 24 and 25.
    expect(unnamed / fanned).toBeLessThan(0.22);
  });
});

describe("session memory", () => {
  const derived = STOREFRONT;
  const nodes = derived.nodes as Node[];
  const edges = derived.edges as Edge[];

  it("pins nothing measured in another face, so names settling in the product font land on a fresh open's picture", () => {
    const full = modelOf(nodes, edges);
    const frameAt = (charPx: number): FlatGraphFrame => ({
      areaPx: { width: 1600, height: 900 },
      titles: new Map(full.domains.map((d) => [d.id, { halfWidthPx: d.label.length * charPx, topPx: 18, bottomPx: 64 }])),
      capDiscPx: TOKENS.paint.capDiscMaxPx,
      hubPx: 0,
    });
    claimFlatGraphFolder("face-fresh");
    const fresh = placedScene(full, TOKENS.layout, flatGraphPins("face-fresh", full, "product"), frameAt(7)).graph!;
    claimFlatGraphFolder("face-late");
    settleFlatGraph("face-late", full, placedScene(full, TOKENS.layout, flatGraphPins("face-late", full, "fallback"), frameAt(5)).graph!, "settled", "fallback");
    const late = placedScene(full, TOKENS.layout, flatGraphPins("face-late", full, "product"), frameAt(7)).graph!;
    expect([...late.positions]).toEqual([...fresh.positions]);
  });

  it("remembers one folder at a time: another's places pin nothing, and a layout that answers after the person left is dropped", () => {
    const model = modelOf(nodes, edges);
    const frame: FlatGraphFrame = { areaPx: { width: 1600, height: 900 }, titles: new Map(), capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: 0 };
    const layout = placedScene(model, TOKENS.layout, null, frame).graph!;
    claimFlatGraphFolder("worktree-a");
    settleFlatGraph("worktree-a", model, layout, "settled", "product");
    expect(flatGraphPins("worktree-a", model, "product")).not.toBeNull();
    expect(flatGraphPins("worktree-b", model, "product"), "the same concepts in another folder").toBeNull();
    claimFlatGraphFolder("worktree-b");
    settleFlatGraph("worktree-a", model, layout, "settled", "product");
    expect(flatGraphPins("worktree-b", model, "product"), "worktree-a's late answer").toBeNull();
  });

  it("moves nothing already on the map when one capability comes and goes in a window made smaller since", () => {
    const frameOf = (model: DialModel, width: number, height: number): FlatGraphFrame => {
      const input = { model, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "product" };
      return { areaPx: { width, height }, titles: domainTitleBlocks(input), compactTitles: domainTitleBlocks(input, "name"), capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: hubBlockReachPx(input) };
    };
    const outside: Node[] = [...nodes, { id: "lone-a", kind: "capability" }, { id: "lone-b", kind: "capability" }];
    const before = modelOf(outside, edges);
    expect(before.orphanIds).toEqual(["lone-a", "lone-b"]);
    for (const { id: domainId } of before.domains) {
      const after = modelOf([...outside, { id: "made-outside", kind: "capability", title: "Made outside" }], [...edges, { from: domainId, to: "made-outside", type: "contains" }]);
      expect(after.domainOf.get("made-outside"), "the model takes it into the domain").toBe(domainId);
      claimFlatGraphFolder(`one-comes-${domainId}`);
      const folder = `one-comes-${domainId}`;
      const first = placedLayout(before, TOKENS.layout, null, frameOf(before, 1300, 940));
      settleFlatGraph(folder, before, first, "settled", "product");
      const grown = placedLayout(after, TOKENS.layout, flatGraphPins(folder, after, "product"), frameOf(after, 620, 560));
      settleFlatGraph(folder, after, grown, "settled", "product");
      const back = placedLayout(before, TOKENS.layout, flatGraphPins(folder, before, "product"), frameOf(before, 620, 560));
      const at = grown.positions.get("made-outside")!;
      const centre = grown.positions.get(domainId)!;
      const nearest = [...grown.positions].filter(([id]) => after.domainById.has(id)).sort(([, a], [, b]) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0]![0];
      expect(nearest, `the new one stands by ${domainId}, at ${Math.round(Math.hypot(at.x - centre.x, at.y - centre.y))}`).toBe(domainId);
      const moved = (layout: FlatGraphLayout) => [...first.positions].filter(([id, p]) => {
        const now = layout.positions.get(id)!;
        return Math.hypot(now.x - p.x, now.y - p.y) > 0.01;
      }).map(([id]) => id);
      expect(moved(grown), `added to ${domainId}`).toEqual([]);
      expect(moved(back), `removed from ${domainId}`).toEqual([]);
    }
    claimFlatGraphFolder("one-comes-done");
  });


});

describe("selection reach", () => {
  const nodes: Node[] = [
    { id: "p", kind: "project" }, { id: "d1", kind: "domain" }, { id: "d2", kind: "domain" },
    ...["a", "b", "c", "e", "f", "g"].map((id) => ({ id, kind: "capability" })), { id: "x", kind: "element" }, { id: "y", kind: "element" },
  ];
  const contains = (from: string, to: string): Edge => ({ from, to, type: "contains" });
  const edges: Edge[] = [
    contains("p", "d1"), contains("p", "d2"), contains("d1", "a"), contains("d1", "b"), contains("d1", "c"),
    contains("d2", "e"), contains("d2", "f"), contains("d2", "g"), contains("a", "x"), contains("c", "y"),
    { from: "a", to: "e", type: "depends_on" },
    { from: "e", to: "a", type: "depends_on" },
    { from: "y", to: "a", type: "depends_on" },
    { from: "c", to: "a", type: "depends_on" },
    { from: "b", to: "a", type: "depends_on" },
    { from: "a", to: "b", type: "related_to" },
    { from: "a", to: "g", type: "related_to" },
    { from: "a", to: "f", type: "is_a" },
  ];
  const model = modelOf(nodes, edges);

  it("draws each relation of the focus as its kind, once per far capability and direction", () => {
    const lines = resolveGraphAttention(model, "a", true).lines.map((l) => `${l.kind}:${l.from}>${l.to}`).sort();
    expect(lines).toEqual(["broader:a>f", "neededBy:b>a", "neededBy:c>a", "neededBy:e>a", "neededBy:y>a", "needs:a>e", "relates:a>g"]);
  });

  it("counts and reaches exactly the directed connections the detail panel lists, not its elements' relations", () => {
    const panelOf = (id: string, ns: readonly Node[], es: readonly Edge[]) => {
      const groups = groupConnectionsByRole(buildConnections(id, ns.map((n) => ({ ...n, title: n.title ?? n.id })), es));
      const directed = (rows: typeof groups.dependsOn) => rows.filter((c) => !(c.relationTypes ?? [c.relationType]).every((t) => t === "is_a"));
      return { needs: directed(groups.dependsOn).length, neededBy: directed(groups.usedBy).length, ids: new Set([...groups.dependsOn, ...groups.usedBy, ...groups.related].map((c) => c.id)) };
    };
    const reachOf = (m: DialModel, id: string) => {
      const att = resolveGraphAttention(m, id, true);
      return { needs: att.reach!.needs, neededBy: att.reach!.neededBy, ids: new Set(att.lines.map((l) => (l.from === id ? l.to : l.from))) };
    };
    const panel = panelOf("a", nodes, edges);
    expect({ needs: panel.needs, neededBy: panel.neededBy }).toEqual({ needs: 1, neededBy: 4 });
    expect(reachOf(model, "a"), "a broader concept is drawn but counted by neither side").toEqual({ needs: 1, neededBy: 4, ids: new Set(["b", "c", "e", "f", "g", "y"]) });
    for (const d of [DOGFOOD, STOREFRONT]) {
      const vault = modelOf(d.nodes as Node[], d.edges as Edge[]);
      for (const id of vault.capabilityById.keys()) {
        const shown = panelOf(id, d.nodes as Node[], d.edges as Edge[]);
        const drawn = reachOf(vault, id);
        expect({ needs: drawn.needs, neededBy: drawn.neededBy }, id).toEqual({ needs: shown.needs, neededBy: shown.neededBy });
        for (const far of drawn.ids) expect(shown.ids.has(far), `${id} draws ${far}`).toBe(true);
      }
    }
  });

  it("counts distinct concepts on each side of the reach, and an element focus only its own relations", () => {
    expect(resolveGraphAttention(model, "a", true).reach).toEqual({ needs: 1, neededBy: 4 });
    expect(resolveGraphAttention(model, "c", true).reach).toEqual({ needs: 1, neededBy: 0 });
    const lone = resolveGraphAttention(model, "x", true);
    expect([lone.reach, lone.lines.length, [...lone.lit!].sort()]).toEqual([{ needs: 0, neededBy: 0 }, 0, ["a", "d1", "x"]]);
    const element = resolveGraphAttention(model, "y", true);
    expect([element.reach, element.lines.map((l) => l.key)]).toEqual([{ needs: 1, neededBy: 0 }, ["needs:y>a"]]);
  });

  it("writes the reach line without a zero side", () => {
    const labels = { ...LABELS, reachNeeds: (n: number) => `needs ${n}`, reachNeededBy: (n: number) => `needed by ${n}` };
    expect(reachText(labels, { needs: 2, neededBy: 0 })).toBe("needs 2");
    expect(reachText(labels, { needs: 0, neededBy: 0 })).toBeNull();
  });

  it.each(VAULTS)("prints no concept name over another for any selection in the %s vault, and leaves none of its ends out", (_name, vault) => {
    const layout = layoutOf(vault);
    const overprinted: string[] = [];
    let leftOut = 0;
    let leaders = 0;
    const strayLeaders: string[] = [];
    const struckNames: string[] = [];
    const hoverLeaders: string[] = [];
    for (const at of [0.37, 0.75]) {
      const scale = stepScale(zoomStep(at, TOKENS.paint.zoomStepsPerOctave), TOKENS.paint.zoomStepsPerOctave);
      for (const id of [...vault.capabilityById.keys(), ...vault.capabilityOf.keys()]) {
        const admitted = namesAt(vault, layout, scale, id);
        const concepts = admitted.names.filter((n) => n.role !== "domain" && n.role !== "units" && n.role !== "project");
        const fanned = fanAnchors(vault, layout, scale, id);
        for (const pair of overlapping(concepts, layout, scale, fanned)) overprinted.push(`${id} at ${at}: ${pair}`);
        const mustName = cachedGraphAttention(vault, id, true).named;
        for (const end of mustName) if (vault.capabilityById.has(end) && !admitted.ids.has(end)) leftOut += 1;
        for (const n of concepts) {
          if (!n.leader || fanned.has(n.id)) continue;
          leaders += 1;
          if (!mustName.has(n.id) || n.id === id) strayLeaders.push(`${id} at ${at}: ${n.id}`);
          const mark = layout.positions.get(n.id)!;
          const s = leaderSegment(n, Math.abs(n.dx) - TOKENS.paint.nameGapPx, TOKENS.paint.namePadPx);
          for (const other of admitted.names) {
            if (other === n) continue;
            const p = fanned.get(other.id) ?? layout.positions.get(other.id) ?? { x: 0, y: 0 };
            const pad = TOKENS.paint.namePadPx;
            const glyphs = { minX: p.x * scale + other.box.minX + pad, maxX: p.x * scale + other.box.maxX - pad, minY: p.y * scale + other.box.minY + pad, maxY: p.y * scale + other.box.maxY - pad };
            if (segmentCrossesBox(mark.x * scale + s.x0, mark.y * scale + s.y0, mark.x * scale + s.x1, mark.y * scale + s.y1, glyphs)) struckNames.push(`${id} at ${at}: ${n.id} over ${other.id}`);
          }
        }
        const pointedAt = cachedGraphAttention(vault, id, false);
        const hovered = admittedNames({
          model: vault, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
          elementLabel: (of) => of, staleByDomain: null, lit: pointedAt.lit, focusId: id, attentionKey: pointedAt.key, agentFocusId: null,
          selected: false, named: pointedAt.named, reach: pointedAt.reach, lines: pointedAt.lines, discRadius: () => 4, elementSpacingPx: TOKENS.paint.elementNameSpacingPx * 2, hubCaption: null,
        });
        for (const n of hovered.names) if (n.leader) hoverLeaders.push(`${id} at ${at}: ${n.id}`);
      }
    }
    expect(leaders, "some name with no side on its row is set a row off, with a leader").toBeGreaterThan(0);
    expect(strayLeaders, "only a far end's name leaves its row").toEqual([]);
    expect(struckNames, "no leader runs through a name").toEqual([]);
    expect(hoverLeaders, "pointing moves no name off its row").toEqual([]);
    expect(leftOut, "a far end with no name").toBe(0);
    expect(overprinted).toEqual([]);
  });

  it("draws a leader from its mark's rim to one pad short of the text", () => {
    const name: PlacedName = { id: "x", role: "capability", text: "x", font: "", dx: 12, dy: -16, align: "left", box: { minX: 0, maxX: 0, minY: 0, maxY: 0 }, leader: true };
    const s = leaderSegment(name, 5, 3);
    expect(Math.hypot(s.x0, s.y0)).toBeCloseTo(5);
    expect(s.x0 / s.y0).toBeCloseTo(12 / -16);
    expect([s.x1, s.y1]).toEqual([9, -16]);
    const left = leaderSegment({ ...name, dx: -12, align: "right" }, 5, 3);
    expect([left.x1, left.y1]).toEqual([-9, -16]);
  });

  it("names every lit endpoint and the selection even at a crowded zoom, and keeps the selection off every domain name", () => {
    const layout = layoutOf(model);
    for (const scale of [0.25, 0.5, 1]) {
      const admitted = namesAt(model, layout, scale, "a", null, 0);
      for (const id of ["a", "b", "c", "e", "f", "g"]) expect(admitted.ids.has(id), `${id} at ${scale}`).toBe(true);
      const boxAt = (n: PlacedName) => {
        const at = layout.positions.get(n.id)!;
        return { minX: at.x * scale + n.box.minX, maxX: at.x * scale + n.box.maxX, minY: at.y * scale + n.box.minY, maxY: at.y * scale + n.box.maxY };
      };
      const titles = admitted.names.filter((n) => n.role === "domain").map(boxAt);
      for (const s of admitted.names.filter((n) => n.id === "a").map(boxAt)) {
        for (const t of titles) expect(s.minX < t.maxX && t.minX < s.maxX && s.minY < t.maxY && t.minY < s.maxY, `selection on a title at ${scale}`).toBe(false);
      }
    }
  });

  it("sets a lit element's name off its mark where no side is free, rather than drop or overprint it", () => {
    const elementIds = Array.from({ length: 8 }, (_, k) => `x${k}`);
    const crowded = modelOf(
      [...nodes, ...elementIds.map((id) => ({ id, kind: "element", title: `implementation role ${id}` }))],
      [...edges, ...elementIds.flatMap((id) => [contains("b", id), { from: id, to: "a", type: "depends_on" }])],
    );
    const layout = layoutOf(crowded);
    const scales = [0.25, 0.5, 1, 2];
    const admissions = scales.map((scale) => namesAt(crowded, layout, scale, "a"));
    admissions.forEach((admitted, k) => {
      const scale = scales[k]!;
      expect(admitted.ids.has("a"), `selection at ${scale}`).toBe(true);
      for (const id of ["b", "c", "e", "f", "g"]) expect(admitted.ids.has(id), `capability ${id} at ${scale}`).toBe(true);
      expect(overlapping(admitted.names.filter((n) => n.role !== "domain" && n.role !== "units" && n.role !== "project"), layout, scale, fanAnchors(crowded, layout, scale, "a")), `at ${scale}`).toEqual([]);
    });
    for (const admitted of admissions) expect(elementIds.filter((id) => !admitted.ids.has(id))).toEqual([]);
  });
});

describe("a lit element's name beside the selection", () => {
  const contains = (from: string, to: string): Edge => ({ from, to, type: "contains" });
  const label = "implementation role y";
  // `y`, an element of `c`, needs the selected `a`: the selection names it.
  const model = modelOf(
    [
      { id: "p", kind: "project" }, { id: "d1", kind: "domain" }, { id: "d2", kind: "domain" },
      ...["a", "c", "k1", "k2"].map((id) => ({ id, kind: "capability" })), { id: "y", kind: "element", title: label },
    ],
    [
      contains("p", "d1"), contains("p", "d2"), contains("d1", "a"), contains("d1", "c"), contains("d2", "k1"), contains("d2", "k2"),
      contains("c", "y"), { from: "y", to: "a", type: "depends_on" },
    ],
  );
  const attention = resolveGraphAttention(model, "a", true);
  const t = TOKENS.paint;
  const capPx = 6;
  // At scale 1 and growth 1 a world unit is a pixel; `y` sits at the origin.
  const nameW = measure(label, `400 ${t.elementNamePx}px sans-serif`);
  const near = t.elementDotPx + t.nameGapPx - t.namePadPx;
  const half = t.elementNamePx / 2 + t.namePadPx;
  const selectedPx = Math.max(capPx, t.selectedDiscPx);
  const ringedPx = selectedPx + t.selectedRingGapPx + t.selectedRingPx;

  function admitWith(k2: { x: number; y: number }) {
    const positions = new Map([
      ["p", { x: 0, y: -600 }], ["d1", { x: 400, y: 400 }], ["d2", { x: -400, y: 400 }], ["c", { x: 500, y: 500 }], ["y", { x: 0, y: 0 }],
      // Right of `y` only the selection's ring reaches; below, its disc.
      ["a", { x: near + nameW / 2, y: half + (selectedPx + ringedPx) / 2 }],
      ["k1", { x: -(near + nameW), y: 0 }],
      ["k2", k2],
    ]);
    const item = (id: string, domainId: string, elementIds: string[] = []) => ({ id, domainId, direct: false, elementIds });
    const clusters = [
      { domainId: "d1", centre: positions.get("d1")!, footprint: 100, items: [item("a", "d1"), item("c", "d1", ["y"])] },
      { domainId: "d2", centre: positions.get("d2")!, footprint: 100, items: [item("k1", "d2"), item("k2", "d2")] },
    ];
    const layout: FlatGraphLayout = {
      positions, itemAt: new Map(), clusters, clusterByDomain: new Map(clusters.map((c) => [c.domainId, c])),
      orphanIds: [], extent: { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 }, compactTitles: false,
    };
    return admittedNames({
      model, layout, tokens: t, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale: 1, growth: 1,
      elementLabel: (id) => (id === "y" ? label : id), staleByDomain: null, lit: attention.lit, focusId: "a", attentionKey: attention.key,
      agentFocusId: null, selected: true, named: attention.named, reach: attention.reach, lines: attention.lines,
      discRadius: (id) => (model.domainById.has(id) ? t.domainDiscPx : capPx), elementSpacingPx: t.elementNameSpacingPx, hubCaption: null,
    }).names.filter((n) => n.id === "y");
  }

  it("names an element with no clear side on another concept's disc, never on the selection's ring or disc", () => {
    expect(attention.named.has("y")).toBe(true);
    const placed = admitWith({ x: 0, y: -(half + capPx + 1) });
    expect(placed).toHaveLength(1);
    const { box } = placed[0]!;
    expect(box.maxX <= 0 || box.maxY <= -near, "left of or above the element, away from the selection").toBe(true);
  });

  it("names it on the one side clear of every disc and the ring", () => {
    const placed = admitWith({ x: -900, y: -900 });
    expect(placed.map((n) => ({ align: n.align, above: n.box.maxY <= -near }))).toEqual([{ align: "center", above: true }]);
  });
});

describe("domain reach", () => {
  const nodes: Node[] = [
    { id: "p", kind: "project" }, ...["d1", "d2", "d3", "d4"].map((id) => ({ id, kind: "domain" })),
    ...["a", "b", "e", "f", "g", "h"].map((id) => ({ id, kind: "capability" })), { id: "z", kind: "element" },
  ];
  const contains = (from: string, to: string): Edge => ({ from, to, type: "contains" });
  const edges: Edge[] = [
    contains("p", "d1"), contains("p", "d2"), contains("p", "d3"), contains("p", "d4"),
    contains("d1", "a"), contains("d1", "b"), contains("d2", "e"), contains("d2", "f"), contains("d3", "g"), contains("d4", "h"), contains("g", "z"),
    { from: "a", to: "e", type: "depends_on" },
    { from: "b", to: "e", type: "depends_on" },
    { from: "e", to: "a", type: "depends_on" },
    { from: "z", to: "a", type: "depends_on" },
    { from: "a", to: "h", type: "related_to" },
  ];
  const model = modelOf(nodes, edges);
  const drawn = (id: string, selected: boolean) =>
    resolveGraphAttention(model, id, selected).lines.map((l) => `${l.kind}:${l.from}>${l.to}x${l.weight}`).sort();

  it("draws one line per partner domain and direction, weighted by the relations between them, and both ways for a two-way pair", () => {
    expect(drawn("d1", true)).toEqual(["neededBy:d2>d1x1", "neededBy:d3>d1x1", "needs:d1>d2x2"]);
    expect(drawn("d1", false)).toEqual(drawn("d1", true));
    expect(drawn("d4", true), "a relates-only pair draws no line").toEqual([]);
  });

  it("lights the partner domains but not their members, and counts domains on each side", () => {
    const att = resolveGraphAttention(model, "d1", true);
    expect(att.reach).toEqual({ needs: 1, neededBy: 2 });
    for (const id of ["d1", "a", "b", "d2", "d3"]) expect(att.lit!.has(id), id).toBe(true);
    for (const id of ["e", "f", "g", "z", "d4", "h"]) expect(att.lit!.has(id), id).toBe(false);
    expect([...att.named].sort()).toEqual(["d1", "d2", "d3"]);
  });

  it("counts exactly the partner domains the detail panel lists, on every bundled vault", () => {
    for (const d of [DOGFOOD, STOREFRONT]) {
      const vault = modelOf(d.nodes as Node[], d.edges as Edge[]);
      let partnered = 0;
      for (const id of vault.domainById.keys()) {
        const panel = readDomainUsage(vault, id)!;
        const att = resolveGraphAttention(vault, id, true);
        expect(att.reach, id).toEqual({ needs: panel.needs.length, neededBy: panel.usedBy.length });
        const weights = (kind: "needs" | "neededBy") => att.lines.filter((l) => l.kind === kind).map((l) => `${l.from === id ? l.to : l.from}x${l.weight}`).sort();
        expect(weights("needs"), id).toEqual(panel.needs.map((r) => `${r.domainId}x${r.links}`).sort());
        expect(weights("neededBy"), id).toEqual(panel.usedBy.map((r) => `${r.domainId}x${r.links}`).sort());
        if (att.lines.length > 0) partnered += 1;
      }
      expect(partnered, "the vault has domains with partners").toBeGreaterThan(0);
    }
  });

  it("captions every domain at rest with its reach, and gives the selected domain's row the same words as its reach line", () => {
    const layout = layoutOf(model);
    const labels = { ...LABELS, reachNeeds: (n: number) => `needs ${n}`, reachNeededBy: (n: number) => `needed by ${n}`, reachNone: () => "no partner" };
    const reachLines = (selected: boolean, id = "d1") => {
      const att = resolveGraphAttention(model, id, selected);
      return admittedNames({
        model, layout, tokens: TOKENS.paint, labels, measureText: measure, fontFamily: "sans-serif", scale: 1, growth: 1,
        elementLabel: (id) => id, staleByDomain: null, lit: att.lit, focusId: att.focusId, attentionKey: att.key, agentFocusId: null,
        selected, named: att.named, reach: att.reach, lines: att.lines, discRadius: () => 4, elementSpacingPx: 0, hubCaption: null,
      }).names.filter((n) => n.id === id && n.role !== "domain");
    };
    const selected = reachLines(true);
    expect(selected.map((n) => [n.role, n.text])).toEqual([["reach", "needs 1 · needed by 2"]]);
    expect(reachLines(false).map((n) => [n.role, n.text])).toEqual([["units", "needs 1 · needed by 2"]]);
    expect(reachLines(false, "d4").map((n) => n.text), "a relates-only domain has no dependency to state").toEqual(["no partner"]);
    expect(reachLines(true, "d4").map((n) => [n.role, n.text]), "selected, it keeps the same row").toEqual([["units", "no partner"]]);
    expect(selected[0]!.box, "the reach line takes the caption's row").toEqual(expect.objectContaining({ minY: reachLines(false)[0]!.box.minY }));
  });

  it("reserves each domain's title block wide enough for the reach line its selection writes, on every bundled vault", () => {
    const labels = { ...LABELS, units: (c: number, e: number) => `역량 ${c} · 요소 ${e}`, reachNeeds: (n: number) => `${n}곳이 필요`, reachNeededBy: (n: number) => `${n}곳에서 필요` };
    const wider: string[] = [];
    for (const [name, vault] of VAULTS) {
      const layout = layoutOf(vault);
      const blocks = domainTitleBlocks({ model: vault, tokens: TOKENS.paint, labels, measureText: measure, fontFamily: "sans-serif" });
      for (const id of vault.domainById.keys()) {
        const att = resolveGraphAttention(vault, id, true);
        const row = admittedNames({
          model: vault, layout, tokens: TOKENS.paint, labels, measureText: measure, fontFamily: "sans-serif", scale: 1, growth: 1,
          elementLabel: (of) => of, staleByDomain: null, lit: att.lit, focusId: id, attentionKey: att.key, agentFocusId: null,
          selected: true, named: att.named, reach: att.reach, lines: att.lines, discRadius: () => TOKENS.paint.domainDiscPx, elementSpacingPx: 0, hubCaption: null,
        }).names.find((n) => n.id === id && n.role === "reach");
        if (row && Math.max(-row.box.minX, row.box.maxX) > blocks.get(id)!.halfWidthPx + 1e-6) wider.push(`${name} ${id}: ${row.text}`);
      }
    }
    expect(wider).toEqual([]);
  });

  it("raises a partner domain's title only where it clears every disc, on every bundled vault", () => {
    let raised = 0;
    const onDiscs: string[] = [];
    for (const [name, vault] of VAULTS) {
      const layout = layoutOf(vault);
      const radius = (id: string) => (vault.domainById.has(id) ? graphDiscRadiusPx("domain", 0, TOKENS.paint, 1)
        : graphDiscRadiusPx("capability", vault.capabilityById.get(id)?.elementIds.length ?? 0, TOKENS.paint, 1));
      const discs = layout.clusters.flatMap((c) => [c.domainId, ...c.items.filter((it) => !it.direct).map((it) => it.id)]);
      for (const focus of vault.domainById.keys()) for (const selected of [true, false]) for (const scale of [0.5, 1, 2]) {
        const att = resolveGraphAttention(vault, focus, selected);
        const admitted = admittedNames({
          model: vault, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
          elementLabel: (id) => id, staleByDomain: null, lit: att.lit, focusId: focus, attentionKey: att.key, agentFocusId: null,
          selected, named: att.named, reach: att.reach, lines: att.lines, discRadius: radius, elementSpacingPx: 0, hubCaption: null,
        });
        for (const n of admitted.names.filter((n) => n.id !== focus && vault.domainById.has(n.id) && n.dy < 0)) {
          raised += 1;
          const at = layout.positions.get(n.id)!;
          const box = { minX: at.x * scale + n.box.minX, maxX: at.x * scale + n.box.maxX, minY: at.y * scale + n.box.minY, maxY: at.y * scale + n.box.maxY };
          for (const id of discs) {
            const p = layout.positions.get(id)!;
            const r = radius(id);
            if (box.minX < p.x * scale + r && p.x * scale - r < box.maxX && box.minY < p.y * scale + r && p.y * scale - r < box.maxY) onDiscs.push(`${name} ${focus} ${scale}: ${n.role} of ${n.id} on ${id}`);
          }
        }
      }
    }
    expect(raised, "some partner title rises").toBeGreaterThan(0);
    expect(onDiscs).toEqual([]);
  });
});

describe("domain line curve", () => {
  /** One large domain beside small ones: its member star reaches far enough that a trim scaled only by length passes the bow's control. */
  const SIZES = [40, 1, 1, 6, 6];
  const ELEMENTS_PER_CAPABILITY = 5;
  const DEPENDS: [number, number][] = [[0, 1], [0, 2], [3, 0], [4, 0]];
  const nodes: Node[] = [{ id: "p", kind: "project" }];
  const edges: Edge[] = [];
  SIZES.forEach((size, d) => {
    nodes.push({ id: `d${d}`, kind: "domain" });
    edges.push({ from: "p", to: `d${d}`, type: "contains" });
    for (let c = 0; c < size; c += 1) {
      nodes.push({ id: `c${d}-${c}`, kind: "capability" });
      edges.push({ from: `d${d}`, to: `c${d}-${c}`, type: "contains" });
      for (let e = 0; e < ELEMENTS_PER_CAPABILITY; e += 1) {
        nodes.push({ id: `e${d}-${c}-${e}`, kind: "element" });
        edges.push({ from: `c${d}-${c}`, to: `e${d}-${c}-${e}`, type: "contains" });
      }
    }
  });
  for (const [a, b] of DEPENDS) edges.push({ from: `c${a}-0`, to: `c${b}-0`, type: "depends_on" });
  const model = modelOf(nodes, edges);
  const layout = layoutOf(model);
  const P = TOKENS.paint;
  const fit = Math.min(1100 / (layout.extent.maxX - layout.extent.minX), 880 / (layout.extent.maxY - layout.extent.minY));
  const views = [fit, fit * 3].flatMap((scale) => [1, P.growthMax].map((growth) => ({ scale, growth })));
  const lines = resolveGraphAttention(model, "d0", true).lines;

  it("runs every line from one domain's disc to the other's, inside a large star too", () => {
    expect(lines.length).toBe(DEPENDS.length);
    for (const { scale, growth } of views) {
      const disc = graphDiscRadiusPx("domain", 0, P, growth);
      const drawn = linePolylines(lines, layout, P, scale, () => disc, null);
      const ends = drawn.map((pts, i) => {
        const [from, to] = [lines[i]!.from, lines[i]!.to].map((id) => layout.positions.get(id)!);
        return [Math.hypot(pts[0]! - from!.x, pts[1]! - from!.y), Math.hypot(pts.at(-2)! - to!.x, pts.at(-1)! - to!.y)].map((d) => d * scale);
      });
      expect(ends.length).toBe(lines.length);
      for (const [start, end] of ends) {
        expect(start).toBeCloseTo(disc, 6);
        expect(end).toBeCloseTo(disc + P.arcTrimPx / 2, 6);
      }
    }
  });

  it("passes beside the project's name and disc at every zoom, on every bundled vault", () => {
    const through: string[] = [];
    let bent = 0;
    for (const [name, vault] of VAULTS) {
      const layout = layoutOf(vault);
      const discRadius = (id: string) => (id === vault.projectId ? P.projectDiscPx : P.domainDiscPx);
      const hub = hubBlockOf({ model: vault, layout, tokens: P, measureText: measure, fontFamily: "sans-serif", discRadius });
      if (!hub) continue;
      const overview = Math.min(1100 / (layout.extent.maxX - layout.extent.minX), 880 / (layout.extent.maxY - layout.extent.minY));
      for (const focus of vault.domainById.keys()) {
        const lines = resolveGraphAttention(vault, focus, true).lines.filter((l) => vault.domainById.has(l.from) && vault.domainById.has(l.to));
        for (const scale of [1, 1.4, 2, 4].map((k) => overview * k)) {
          const box = { minX: hub.at.x - hub.halfWidthPx / scale, maxX: hub.at.x + hub.halfWidthPx / scale, minY: hub.at.y - hub.upPx / scale, maxY: hub.at.y + hub.downPx / scale };
          const crosses = (pts: Float64Array) => linesCross([pts], box);
          bent += linePolylines(lines, layout, P, scale, discRadius, null).filter(crosses).length;
          linePolylines(lines, layout, P, scale, discRadius, hub).forEach((pts, i) => {
            if (crosses(pts)) through.push(`${name} ${lines[i]!.key} at ${(scale / overview).toFixed(1)}x`);
          });
        }
      }
    }
    expect(bent, "some line would run through the project's name").toBeGreaterThan(0);
    expect(through).toEqual([]);
  });

  it("gives names each line as one forward run from its trimmed start to its trimmed end", () => {
    for (const { scale, growth } of views) {
      const disc = () => graphDiscRadiusPx("domain", 0, P, growth);
      for (const pts of linePolylines(lines, layout, P, scale, disc, null)) {
        const chord = { x: pts[pts.length - 2]! - pts[0]!, y: pts[pts.length - 1]! - pts[1]! };
        for (let k = 0; k + 3 < pts.length; k += 2) {
          expect((pts[k + 2]! - pts[k]!) * chord.x + (pts[k + 3]! - pts[k + 1]!) * chord.y, `segment ${k / 2} at ${(scale / fit).toFixed(0)}x`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe("name sides under lit lines", () => {
  it("takes the first free side no line crosses, in the fixed order, and backs the first free side when every one is crossed", () => {
    const sides = ["right", "left", "below", "above"];
    expect(chooseSide(sides, () => true, (s) => s === "right")).toEqual({ side: "left", backed: false });
    expect(chooseSide(sides, (s) => s !== "left", (s) => s === "right")).toEqual({ side: "below", backed: false });
    expect(chooseSide(sides, (s) => s !== "right", () => true)).toEqual({ side: "left", backed: true });
    expect(chooseSide(sides, () => false, () => false)).toBeNull();
  });

  it("finds a segment that enters a box, and misses one that passes beside it", () => {
    const box = { minX: 0, maxX: 10, minY: 0, maxY: 4 };
    expect(segmentCrossesBox(-5, 2, 15, 2, box)).toBe(true);
    expect(segmentCrossesBox(5, -10, 5, 10, box)).toBe(true);
    expect(segmentCrossesBox(-5, 5, 15, 6, box)).toBe(false);
    expect(segmentCrossesBox(11, 0, 20, 4, box)).toBe(false);
  });

  const hub: Node[] = [
    { id: "p", kind: "project" }, { id: "d", kind: "domain" }, { id: "o", kind: "domain" },
    ...["s", "n1", "n2", "n3", "n4", "n5", "f1", "f2"].map((id) => ({ id, kind: "capability", title: `${id} capability name` })),
  ];
  const hubEdges: Edge[] = [
    { from: "p", to: "d", type: "contains" }, { from: "p", to: "o", type: "contains" },
    ...["s", "n1", "n2", "n3", "n4", "n5"].map((id) => ({ from: "d", to: id, type: "contains" })),
    { from: "o", to: "f1", type: "contains" }, { from: "o", to: "f2", type: "contains" },
    ...["n1", "n2", "n3", "f1"].map((to) => ({ from: "s", to, type: "depends_on" })),
    ...["n4", "n5", "f2"].map((from) => ({ from, to: "s", type: "depends_on" })),
  ];
  const hubModel = modelOf(hub, hubEdges);

  it("keeps the selected name, and the caption of the concepts outside every domain, clear of the selection ring", () => {
    const contains = (from: string, to: string): Edge => ({ from, to, type: "contains" });
    const model = modelOf(
      [{ id: "p", kind: "project" }, { id: "d", kind: "domain" }, { id: "s", kind: "capability" }, { id: "e", kind: "element" }, { id: "lone", kind: "capability" }],
      [contains("p", "d"), contains("d", "s"), contains("s", "e")],
    );
    const layout = layoutOf(model);
    const t = TOKENS.paint;
    for (const [id, roles] of [["lone", ["orphans", "element"]], ["s", ["capability"]], ["e", ["element"]]] as const) {
      const { names } = namesAt(model, layout, 1, id);
      const own = names.filter((n) => n.id === id && n.role !== "reach");
      expect(own.map((n) => n.role), id).toEqual(roles);
      for (const n of own) {
        // The glyphs' own edge: the box carries the pad.
        const apart = Math.max(n.box.minX + t.namePadPx, -n.box.maxX + t.namePadPx, n.box.minY + t.namePadPx, -n.box.maxY + t.namePadPx);
        expect(apart, `${n.role} of ${id}`).toBeGreaterThanOrEqual(selectedDiscRadius(4, t, 1) + t.selectedRingGapPx + t.selectedRingPx + t.nameGapPx - 1e-6);
      }
    }
  });

  it("keeps every lit name off every lit line unless it draws backed, and the selected name clear of its domain's name", () => {
    const layout = layoutOf(hubModel);
    const lines = resolveGraphAttention(hubModel, "s", true).lines;
    const at = (id: string) => layout.positions.get(id)!;
    for (const scale of [0.5, 1, 1.6]) {
      const admitted = namesAt(hubModel, layout, scale, "s");
      const lit = cachedGraphAttention(hubModel, "s", true).lit!;
      const boxOf = (n: PlacedName) => ({ minX: at(n.id).x * scale + n.box.minX, maxX: at(n.id).x * scale + n.box.maxX, minY: at(n.id).y * scale + n.box.minY, maxY: at(n.id).y * scale + n.box.maxY });
      const crossings = admitted.names.filter((n) => lit.has(n.id) && n.backed !== true).flatMap((n) => {
        const b = boxOf(n);
        return lines.filter((line) => {
          const a = at(line.from);
          const z = at(line.to);
          const cx = (a.x + z.x) / 2 - (z.y - a.y) * TOKENS.paint.lineBow;
          const cy = (a.y + z.y) / 2 + (z.x - a.x) * TOKENS.paint.lineBow;
          const point = (t: number) => ({ x: ((1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t * t * z.x) * scale, y: ((1 - t) ** 2 * a.y + 2 * (1 - t) * t * cy + t * t * z.y) * scale });
          return Array.from({ length: 48 }, (_, k) => [point(k / 48), point((k + 1) / 48)]).some(([p, q]) => segmentCrossesBox(p!.x, p!.y, q!.x, q!.y, b));
        }).map((line) => `${n.role}:${n.id} × ${line.key} at ${scale}`);
      });
      expect(crossings).toEqual([]);
      const title = boxOf(admitted.names.find((n) => n.role === "domain" && n.id === "d")!);
      const gap = TOKENS.paint.selectedTitleGapPx;
      for (const b of admitted.names.filter((n) => n.id === "s").map(boxOf)) {
        const apart = Math.max(title.minX - b.maxX, b.minX - title.maxX, title.minY - b.maxY, b.minY - title.maxY);
        expect(apart, `selected name to domain name at ${scale}`).toBeGreaterThanOrEqual(gap - 1e-6);
      }
    }
  });
});

describe("names under the map's chrome", () => {
  const model = VAULTS[1][1];
  const names = namesAt(model, layoutOf(model), 1, null).names;
  const at = { x: 400, y: 300 };

  it("hides a domain's name and caption together when either line reaches under a panel's column", () => {
    const from = names.findIndex((n, i) => n.role === "domain" && names[i + 1]?.id === n.id && names[i + 1]!.box.minX !== n.box.minX);
    expect(from, "a domain whose caption and name differ in width").toBeGreaterThanOrEqual(0);
    const to = nameBlockEnd(names, from);
    expect(to - from, "the name and its caption are one block").toBe(2);
    const edge = at.x + (names[from]!.box.minX + names[from + 1]!.box.minX) / 2;
    const column = [{ minX: 0, maxX: edge, minY: 0, maxY: 949 }];
    expect(nameBlockClear(names, from, to, at.x, at.y, column), "one line under the column hides both").toBe(false);
    expect(nameBlockClear(names, from, to, at.x + 200, at.y, column), "clear of it, both draw").toBe(true);
  });

  it("hides a name whose concept sits under the explorer even where its tail reaches the gap before the rail", () => {
    const from = names.findIndex((n) => n.role === "capability" && n.align === "right");
    expect(from).toBeGreaterThanOrEqual(0);
    const name = names[from]!;
    const explorer = [{ minX: 0, maxX: 324, minY: 0, maxY: 949 }];
    // The disc under the explorer's edge, the name's start in the 24 px before the rail.
    const x = 12 - name.box.minX;
    expect(x).toBeLessThan(324);
    expect(nameBlockClear(names, from, nameBlockEnd(names, from), x, at.y, explorer)).toBe(false);
  });

  it("draws the selection's own name under a panel however it was selected, and still hides the other names there", () => {
    const from = names.findIndex((n) => n.role === "capability");
    const to = nameBlockEnd(names, from);
    const id = names[from]!.id;
    const panel = [{ minX: 0, maxX: 2000, minY: 0, maxY: 2000 }];
    expect(nameBlockDraws(names, from, to, at.x, at.y, panel, id), "the selection").toBe(true);
    expect(nameBlockDraws(names, from, to, at.x, at.y, panel, "capability:another"), "another concept selected").toBe(false);
    expect(nameBlockDraws(names, from, to, at.x, at.y, panel, null), "nothing selected").toBe(false);
  });
});

describe("flat graph layout reuse", () => {
  it("draws a capability's new title after a retitle that moves no concept", () => {
    const derived = frozenVaultDerivation();
    const nodes = derived.nodes as Node[];
    const edges = derived.edges as Edge[];
    const before = modelOf(nodes, edges);
    const named = namesAt(before, layoutOf(before), 4, null).names.find((n) => n.role === "capability")!;
    const retitle = named.text.toUpperCase() === named.text ? named.text.toLowerCase() : named.text.toUpperCase();
    const after = modelOf(nodes.map((n) => (n.id === named.id ? { ...n, title: retitle } : n)), edges);
    const drawn = namesAt(after, layoutOf(after), 4, null).names.find((n) => n.id === named.id);
    expect(drawn?.text).toBe(retitle);
  });
});

describe("resting capability names in a small window", () => {
  const stars = { order: ["checkout", "cart-pricing", "order-history"], billing: ["invoice", "billing-ledger", "tax-report"], catalog: ["product-detail", "catalog-search", "inventory-sync"] };
  const titles: Record<string, string> = {
    checkout: "결제 승인", "cart-pricing": "장바구니 가격 계산", "order-history": "주문 내역", invoice: "청구서 발행", "billing-ledger": "정산 원장",
    "tax-report": "세금 신고 자료", "product-detail": "상품 상세", "catalog-search": "검색 색인", "inventory-sync": "재고 동기화",
  };
  const capabilities = Object.values(stars).flat();
  const store = modelOf(
    [
      { id: "p", kind: "project" }, ...Object.keys(stars).map((id) => ({ id, kind: "domain" })), ...capabilities.map((id) => ({ id, kind: "capability", title: titles[id] })),
      { id: "payment-gateway", kind: "element" }, { id: "order-repository", kind: "element" }, { id: "invoice-renderer", kind: "element" },
    ],
    [
      ...Object.keys(stars).map((d) => ({ from: "p", to: d, type: "contains" })),
      ...Object.entries(stars).flatMap(([d, members]) => members.map((c) => ({ from: d, to: c, type: "contains" }))),
      { from: "checkout", to: "payment-gateway", type: "contains" }, { from: "order-history", to: "order-repository", type: "contains" }, { from: "invoice", to: "invoice-renderer", type: "contains" },
      { from: "billing-ledger", to: "invoice", type: "depends_on" }, { from: "cart-pricing", to: "catalog-search", type: "depends_on" }, { from: "checkout", to: "billing-ledger", type: "depends_on" },
      { from: "inventory-sync", to: "order-history", type: "depends_on" }, { from: "product-detail", to: "catalog-search", type: "depends_on" }, { from: "tax-report", to: "billing-ledger", type: "depends_on" },
    ],
  );
  // Hangul sets about a full em per syllable, wider than the Latin measure the other cases use.
  const measureHangul = (text: string, font: string) => [...text].reduce((sum, ch) => sum + (/[\uac00-\ud7a3]/.test(ch) ? 1 : 0.6), 0) * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12);

  it("names every capability of a three-member star at the overview, the smallest window included", () => {
    const t = TOKENS.paint;
    const css = cssValues();
    const input = { model: store, tokens: t, labels: LABELS, measureText: measureHangul, fontFamily: "sans-serif hangul" };
    const unnamed: string[] = [];
    for (let width = 560; width <= 1500; width += 40) {
      const area = { width, height: Math.round(width * 0.62) };
      const fitted = placedLayout(store, TOKENS.layout, null, {
        areaPx: area, titles: domainTitleBlocks(input), compactTitles: domainTitleBlocks(input, "name"), capDiscPx: t.capDiscMaxPx, hubPx: hubBlockReachPx({ model: store, tokens: t }),
      });
      const e = fitted.extent;
      const entry = Math.min(area.width / (e.maxX - e.minX), area.height / (e.maxY - e.minY)) * Number(css.get("--map-overview-entry-ratio"));
      const floor = computeEffectiveCameraScaleMin(entry, Number(css.get("--map-camera-min-zoom-ratio")), 0, true);
      const growth = zoomGrowth(1, t);
      const radius = (id: string) => (id === store.projectId ? graphDiscRadiusPx("project", 0, t, growth) : store.domainById.has(id) ? graphDiscRadiusPx("domain", 0, t, growth)
        : capabilityDiscRadiusPx(fitted, store.domainOf.get(id) ?? ORPHAN_ROOM, store.capabilityById.get(id)?.elementIds.length ?? 0, t, entry, growth));
      const admitted = admittedNames({
        model: store, layout: fitted, tokens: t, labels: LABELS, measureText: measureHangul, fontFamily: "sans-serif hangul", scale: entry, growth,
        elementLabel: () => null, staleByDomain: null, lit: null, focusId: null, attentionKey: "rest", agentFocusId: null, selected: false,
        named: new Set(), reach: null, lines: [], discRadius: radius, elementSpacingPx: 0, hubCaption: null, zoomFloorScale: floor,
      });
      unnamed.push(...capabilities.filter((id) => !admitted.ids.has(id)).map((id) => `${id} at ${width}px`));
    }
    expect(unnamed).toEqual([]);
  });
});

describe("resting capability names on the storefront's overview", () => {
  /**
   * The Flat layout's English answers for the storefront sample, per window, recorded from Rust: fixed
   * positions, so these cases test which names are admitted and not where the layout puts discs.
   */
  const frames = (JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/storefront-flat-layout.en.json"), "utf8")) as {
    frames: Record<string, Omit<FlatLayoutReply, "requestNumber" | "outcome" | "durationUs" | "positions"> & { positions: [string, number, number][] }>;
  }).frames;
  const model = vaultModel(STOREFRONT);

  /**
   * A window's answer as the overview's camera fits it, and the resting admission input at a zoom, its
   * floor at the fit. One layout per call, so its steps share one admission cache as the map's do.
   */
  function overviewOf(window: string) {
    const answer = frames[window]!;
    const layout = fromFlatLayoutReply({ ...answer, requestNumber: 1, outcome: "settled", durationUs: 0, positions: new Map(answer.positions.map(([id, x, y]) => [id, { x, y }])) }, model);
    const t = TOKENS.paint;
    const e = layout.extent;
    const { areaWidthPx, areaHeightPx } = answer.fittedAt!;
    const fit = Math.min(areaWidthPx! / (e.maxX - e.minX), areaHeightPx! / (e.maxY - e.minY));
    const inputAt = (scale: number): NameInput => {
      const growth = zoomGrowth(stepScale(zoomStep(scale, t.zoomStepsPerOctave), t.zoomStepsPerOctave) / fit, t);
      const radius = (id: string) => (id === model.projectId ? graphDiscRadiusPx("project", 0, t, growth) : model.domainById.has(id) ? graphDiscRadiusPx("domain", 0, t, growth)
        : capabilityDiscRadiusPx(layout, model.domainOf.get(id) ?? ORPHAN_ROOM, model.capabilityById.get(id)?.elementIds.length ?? 0, t, scale, growth));
      return {
        model, layout, tokens: t, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth,
        elementLabel: () => null, staleByDomain: null, lit: null, focusId: null, attentionKey: "rest", agentFocusId: null, selected: false,
        named: new Set(), reach: null, lines: [], discRadius: radius, elementSpacingPx: 0, hubCaption: null, zoomFloorScale: fit,
      };
    };
    return { layout, fit, inputAt };
  }

  /** The names admitted at rest where the overview's camera fits a window's answer. */
  function restingNamesAt(window: string) {
    const { layout, fit, inputAt } = overviewOf(window);
    const admitted = admittedNames(inputAt(fit));
    return { admitted, overlaps: overlapping(admitted.names, layout, fit) };
  }

  it("prints no domain or project name over another in a window made smaller after the layout was fitted", () => {
    const { layout, fit, inputAt } = overviewOf("1512x982");
    const titlesAt = (scale: number) => {
      const input = { ...inputAt(scale), zoomFloorScale: fit * 0.4 };
      return admittedNames({ ...input, layout: { ...layout } }).names.filter((n) => n.role === "domain" || n.role === "project");
    };
    const whole = titlesAt(fit).length;
    let left = whole;
    for (const share of [0.8, 0.65, 0.5, 0.4]) {
      const titles = titlesAt(fit * share);
      expect(overlapping(titles, layout, fit * share), `at ${share} of the fit`).toEqual([]);
      left = Math.min(left, titles.length);
    }
    // Names did collide at these zooms, or this proves nothing; most of them still stand.
    expect(left).toBeLessThan(whole);
    expect(left).toBeGreaterThan(whole / 2);
  });

  it("names a capability whose row sides are all taken half a row up or down beside its disc, over no other name", () => {
    // Sign-up stands beside both: one's name would run over its disc or its name, the other's over a neighbour's disc or out of the map.
    const { admitted, overlaps } = restingNamesAt("1512x982");
    const ids = ["capability:membership-tier", "capability:account-closure"];
    expect(ids.filter((id) => !admitted.ids.has(id))).toEqual([]);
    // Slid, not on their row: a layout that frees a row side leaves this test nothing to prove.
    expect(ids.filter((id) => admitted.sides.get(id)! < ROW_SIDES)).toEqual([]);
    expect(overlaps).toEqual([]);
  });

  it("slides a name only once every name has had its row, so a slid name takes no row another name needed", () => {
    // Address Book ranks first and has no row side clear; slid up beside its disc it would cover Membership Tier's one row side.
    const { admitted } = restingNamesAt("1280x800");
    expect(admitted.ids.has("capability:membership-tier")).toBe(true);
    expect(admitted.sides.get("capability:membership-tier")).toBeLessThan(ROW_SIDES);
  });

  it("keeps a resting name's other row sides ahead of the sides half a row off, the order the frame tries when a panel covers its own", () => {
    const { admitted } = restingNamesAt("1512x982");
    const offRow = (n: PlacedName) => n.align !== "center" && n.dy !== 0;
    const named = [...admitted.ids].filter((id) => id.startsWith("capability:"));
    expect(named.some((id) => admitted.sides.get(id)! >= ROW_SIDES)).toBe(true);
    for (const id of named) {
      const rowLeft = admitted.sides.get(id)! < ROW_SIDES ? ROW_SIDES - 1 : ROW_SIDES;
      const expected = Array.from({ length: 2 * ROW_SIDES - 1 }, (_, i) => i >= rowLeft);
      expect(admitted.fallbacks.get(id)?.map(offRow), id).toEqual(expected);
    }
  });

  it("zooming in, never holds a slid name where a larger capability left unnamed has a row side, nor past a larger one of its folded star", () => {
    const t = TOKENS.paint;
    const perOctave = t.zoomStepsPerOctave;
    const blocked: string[] = [];
    for (const window of Object.keys(frames)) {
      const { layout, fit, inputAt } = overviewOf(window);
      for (let k = 0; k <= 12; k += 1) {
        const scale = k === 0 ? fit : stepScale(zoomStep(fit, perOctave) + k, perOctave);
        const input = inputAt(scale);
        const admitted = admittedNames(input);
        const scales = [Math.max(fit, stepScale(admitted.step - 0.5, perOctave)), Math.max(fit, stepScale(admitted.step, perOctave)), stepScale(admitted.step + 0.5, perOctave)];
        const ranked = candidates(input, degreeOf(model), scale, null).filter((c) => c.rowSides === ROW_SIDES);
        ranked.forEach((slid, rank) => {
          if (!admitted.ids.has(slid.id) || admitted.sides.get(slid.id)! < ROW_SIDES) return;
          const at = layout.positions.get(slid.id)!;
          const placed = admitted.names.filter((n) => n.id === slid.id);
          for (const larger of ranked.slice(0, rank).filter((c) => !admitted.ids.has(c.id))) {
            const star = model.domainOf.get(larger.id) ?? null;
            const sameFoldedStar = star !== null && star === model.domainOf.get(slid.id) && crowdShare(layout, star, t, scales[0]!, input.growth) < 1;
            const onItsRow = larger.tries().slice(0, ROW_SIDES).some((group) => group.some((row) => placed.some((n) => scales.some((s) => {
              const a = worldBox(at, n.box, s);
              const b = worldBox(layout.positions.get(larger.id)!, row.box, s);
              return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
            }))));
            if (sameFoldedStar || onItsRow) blocked.push(`${window} step ${admitted.step}: ${slid.id} ${sameFoldedStar ? "past" : "on a row of"} ${larger.id}`);
          }
        });
      }
    }
    expect(blocked).toEqual([]);
  });
});
