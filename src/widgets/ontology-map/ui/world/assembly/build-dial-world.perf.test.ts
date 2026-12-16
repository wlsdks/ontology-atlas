// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { beforeAll, describe, expect, it, vi } from "vitest";

import { deriveOntologyFromVault } from "@/entities/docs-vault/lib/derive-ontology-from-vault";
import { buildLocalManifest } from "@/entities/docs-vault/lib/local-manifest/build-local-manifest.fixture";
import { isContainmentRelation } from "@/entities/knowledge-graph";
import { decodeFlatLayoutReply, encodeFlatLayoutRequest, type FlatLayoutRequest } from "@/shared/lib/open-vault/flat-layout-wire";
import { MemoryVault } from "@/tests/helpers/memory-vault";

import { askLayoutProgramSync } from "../../../../../../scripts/design/look/layout-program.mjs";
import { generateScaleVault } from "../../../../../../scripts/perf/gen-scale-vault.mjs";
import { startWorkClock } from "../../../../../../tests/helpers/work-clock";
import { buildDialModel } from "../../../dial/dial-model";
import type { DialLabels, DialModel } from "../../../dial/dial-shapes";
import { circularDomainOrder } from "../../../dial/order";
import type { FlatGraphFrame } from "../../../flat-graph/flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "../../../flat-graph/flat-layout-request";
import { domainTitleBlocks, hubBlockReachPx } from "../../../flat-graph/names/titles";
import { claimFlatGraphFolder, flatGraphPins, flatGraphScene, settleFlatGraph } from "../../../flat-graph/scene";
import { resolveFlatGraphTokens } from "../../../flat-graph/tokens";
import {
  directRelations, readContainmentTree, rollDirectedDomainFlows, rollDomainDependencies, rollRelatesCapabilityPairs, rollRelatesDomainPairs,
  type TreeInputEdge, type TreeInputNode,
} from "../../../model/containment-tree";

const invoked = vi.hoisted(() => ({ reply: new ArrayBuffer(0) }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: () => Promise.resolve(invoked.reply) }));

const { askRustForFlatLayout } = await import("@/shared/lib/open-vault/flat-layout-client");

/**
 * The main thread's two tasks around a Flat layout the app asks Rust for, on the folder of 20,000
 * generated files `perf:app-open --files=20000` opens: the task that builds the request and sends it
 * (`build-dial-world.ts` from the domain order to the client's encode and key), and the task that
 * reads the reply into the scene. Each must stay a task the browser can run between frames.
 */

/**
 * The plan's stop condition is a main-thread task over 50 ms, which the log line reports against.
 * Measured 2026-12-15 on an Apple-silicon Mac, 11,081 concepts: the request task 30.0 to 30.7 ms
 * (the domain order 20 to 22 ms of it, encoding 4 ms), the reply task 3.2 to 3.5 ms. The bounds are
 * five times those, so a change in the order of the work fails here.
 */
const LONG_TASK_MS = 50;
const REQUEST_TASK_BOUND_MS = 155;
const REPLY_TASK_BOUND_MS = 18;
const RUNS = 5;
const FILES = 20_000;
const FACE = "Pretendard Variable";
const DESKTOP_AREA = { width: 1512, height: 982 };
const DIAL_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);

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
  ring: () => "", reading: () => "", settling: () => "", linksShown: () => "",
};
const measureText = (text: string, font: string) => text.length * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12) * 0.6;

/** The generated folder read as the app reads one, and the model the world build makes of it. */
async function generatedModel(files: number): Promise<DialModel> {
  const folder = mkdtempSync(join(tmpdir(), "build-dial-world-perf-"));
  try {
    generateScaleVault(folder, files, "all");
    const texts: Record<string, string> = {};
    const walk = (dir: string) => {
      for (const name of readdirSync(dir).sort()) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith(".md")) texts[relative(folder, path)] = readFileSync(path, "utf8");
      }
    };
    walk(folder);
    const { manifest } = await buildLocalManifest(new MemoryVault(texts).root("vault"));
    const derivation = deriveOntologyFromVault(manifest);
    const treeNodes: TreeInputNode[] = derivation.nodes.filter((n) => DIAL_KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as TreeInputNode["kind"] }));
    const treeEdges: TreeInputEdge[] = derivation.edges.map((e) => ({ source: e.from, target: e.to, kind: isContainmentRelation(e.type) ? "contains" : "depends", relationType: e.type }));
    const tree = readContainmentTree(treeNodes, treeEdges);
    const dependencies = rollDomainDependencies(tree, treeEdges);
    return buildDialModel({
      tree, dependencies,
      flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, treeEdges)),
      elementIds: treeNodes.filter((n) => n.kind === "element").map((n) => n.id),
      relates: rollRelatesCapabilityPairs(tree, treeEdges),
      direct: directRelations(treeEdges),
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;

let model: DialModel;
let frame: FlatGraphFrame;
let replyBytes: Uint8Array;
let replyIds: readonly string[];
let request: FlatLayoutRequest;

beforeAll(async () => {
  model = await generatedModel(FILES);
  const title = { model, tokens: TOKENS.paint, labels: LABELS, measureText, fontFamily: FACE };
  frame = { areaPx: DESKTOP_AREA, titles: domainTitleBlocks(title), compactTitles: domainTitleBlocks(title, "name"), capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: hubBlockReachPx({ model, tokens: TOKENS.paint }) };
  const { order } = circularDomainOrder(model, null);
  request = toFlatLayoutRequest(model, order, TOKENS.layout, null, frame, 1);
  const encoded = encodeFlatLayoutRequest(request);
  replyBytes = askLayoutProgramSync(encoded.bytes);
  replyIds = encoded.ids;
  // A rebuild of a settled folder sends its pins, the larger request.
  claimFlatGraphFolder("build-dial-world-perf");
  settleFlatGraph(model, fromFlatLayoutReply(decodeFlatLayoutReply(replyBytes, replyIds), request), "settled", FACE);
}, 120_000);

/** The request task: domain order, request, pins, then the client's encode, key and kept-reply lookup. */
function requestTask(): number {
  const spent = startWorkClock();
  const { order } = circularDomainOrder(model, null);
  void askRustForFlatLayout(toFlatLayoutRequest(model, order, TOKENS.layout, flatGraphPins(model, FACE), frame, 0)).catch(() => {});
  return spent();
}

/** The reply task: decode, the fitted layout and the scene the painter reads. */
function replyTask(): number {
  const spent = startWorkClock();
  const reply = decodeFlatLayoutReply(replyBytes, replyIds);
  flatGraphScene(request.order, TOKENS.layout, fromFlatLayoutReply(reply, request));
  return spent();
}

describe("the main thread's share of a Flat layout of 20,000 files", () => {
  it("builds and sends the request, and reads the reply into the scene, each in about the time measured", () => {
    expect(flatGraphPins(model, FACE), "the rebuild sends its pins").not.toBeNull();
    invoked.reply = new Uint8Array(replyBytes).buffer;
    const requestMs = median(Array.from({ length: RUNS }, requestTask));
    const replyMs = median(Array.from({ length: RUNS }, replyTask));
    const concepts = decodeFlatLayoutReply(replyBytes, replyIds).positions.size;
    const within = (ms: number) => (ms <= LONG_TASK_MS ? `within the ${LONG_TASK_MS} ms task` : `OVER the ${LONG_TASK_MS} ms task`);
    console.log(`flat layout main thread, ${concepts} concepts: request task ${requestMs.toFixed(1)} ms (${within(requestMs)}), reply task ${replyMs.toFixed(1)} ms (${within(replyMs)}, ${replyBytes.byteLength} reply bytes); median of ${RUNS}`);
    expect(requestMs, "the request task").toBeLessThanOrEqual(REQUEST_TASK_BOUND_MS);
    expect(replyMs, "the reply task").toBeLessThanOrEqual(REPLY_TASK_BOUND_MS);
  });
});
