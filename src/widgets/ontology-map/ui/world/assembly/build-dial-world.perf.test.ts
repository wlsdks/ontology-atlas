// @vitest-environment node
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "@/tests/helpers/map-model";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { beforeAll, describe, expect, it, vi } from "vitest";

import type { FlatLayoutRequest } from "@/shared/lib/open-vault/flat-layout-client";
import { decodeFlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";
import { answeredMapModel } from "@/shared/lib/open-vault/view-layout/map-model-client";
import { conceptPlaces, MODEL_VIEW, numberRequest, writeMapRequest } from "@/shared/lib/open-vault/view-layout/map-wire";
import { holdMapGraph } from "@/shared/lib/open-vault/view-layout/map-graph";
import { writeFlatRequest } from "@/tests/helpers/flat-layout";
import { heldFolderThroughRust } from "@/tests/helpers/held-folder-through-rust";

import { askLayoutProgramSync } from "../../../../../../scripts/design/look/layout-program.mjs";
import { generateScaleVault } from "../../../../../../scripts/perf/gen-scale-vault.mjs";
import { startWorkClock } from "../../../../../../tests/helpers/work-clock";
import type { DialLabels, DialModel } from "../../../dial/dial-shapes";
import type { FlatGraphFrame } from "../../../flat-graph/flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "../../../flat-graph/flat-layout-request";
import { domainTitleBlocks, hubBlockReachPx } from "../../../flat-graph/names/titles";
import { claimFlatGraphFolder, flatGraphPins, flatGraphScene, settleFlatGraph } from "../../../flat-graph/scene";
import { dialModelOf } from "../../../model/map-model";
import { resolveFlatGraphTokens } from "../../../flat-graph/tokens";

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
const MODEL_TASK_BOUND_MS = 50;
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
  reading: () => "", settling: () => "", linksShown: () => "",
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
    const derivation = (await heldFolderThroughRust(texts)).mirror.ontology;
    const treeNodes: MapConcept[] = derivation.nodes.filter((n) => DIAL_KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as MapConcept["kind"] }));
    const treeEdges: MapRelation[] = derivation.edges.map((e) => ({ source: e.from, target: e.to, relationType: e.type }));
    return mapModelOf(treeNodes, treeEdges);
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
let modelBytes: Uint8Array;

beforeAll(async () => {
  model = await generatedModel(FILES);
  const title = { model, tokens: TOKENS.paint, labels: LABELS, measureText, fontFamily: FACE };
  frame = { areaPx: DESKTOP_AREA, titles: domainTitleBlocks(title), compactTitles: domainTitleBlocks(title, "name"), capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: hubBlockReachPx({ model, tokens: TOKENS.paint }) };
  const modelRequest = writeMapRequest(MODEL_VIEW, model.about.graph, null, null, null);
  numberRequest(modelRequest, 1);
  modelBytes = askLayoutProgramSync(modelRequest);
  // The app names the folder it holds and never sends its concepts.
  holdMapGraph(model.about.graph.nodes, { openId: 1, revision: 1, language: "en" });
  request = toFlatLayoutRequest(model, TOKENS.layout, null, frame);
  const encoded = writeFlatRequest(request);
  replyBytes = askLayoutProgramSync(encoded.bytes);
  replyIds = encoded.ids;
  // A rebuild of a settled folder sends its pins, the larger request.
  claimFlatGraphFolder("build-dial-world-perf");
  settleFlatGraph("build-dial-world-perf", model, fromFlatLayoutReply(decodeFlatLayoutReply(replyBytes, replyIds), model), "settled", FACE);
}, 120_000);

/** The request task: request, pins, then the client's encode, key and kept-reply lookup. */
function requestTask(): number {
  const spent = startWorkClock();
  void askRustForFlatLayout(toFlatLayoutRequest(model, TOKENS.layout, flatGraphPins("build-dial-world-perf", model, FACE), frame)).catch(() => {});
  return spent();
}

/** The reply task: decode, the fitted layout and the scene the painter reads. */
function replyTask(): number {
  const spent = startWorkClock();
  const reply = decodeFlatLayoutReply(replyBytes, replyIds);
  flatGraphScene(model.order, TOKENS.layout, fromFlatLayoutReply(reply, model));
  return spent();
}

/** The model task: read Rust's model and name its concepts. One id differs each run, so no kept answer serves it. */
function modelTask(run: number): number {
  const { nodes, edges } = model.about.graph;
  const graph = { nodes: nodes.map((node, k) => (k === nodes.length - 1 ? { ...node, id: `${node.id}-${run}` } : node)), edges };
  const places = conceptPlaces(graph.nodes);
  const spent = startWorkClock();
  dialModelOf(answeredMapModel(graph, places, modelBytes));
  return spent();
}

describe("the main thread's share of a Flat layout of 20,000 files", () => {
  it("builds and sends the request, and reads the reply into the scene, each in about the time measured", () => {
    expect(flatGraphPins("build-dial-world-perf", model, FACE), "the rebuild sends its pins").not.toBeNull();
    invoked.reply = new Uint8Array(replyBytes).buffer;
    const requestMs = median(Array.from({ length: RUNS }, requestTask));
    const replyMs = median(Array.from({ length: RUNS }, replyTask));
    const modelMs = median(Array.from({ length: RUNS }, (_, run) => modelTask(run)));
    const concepts = decodeFlatLayoutReply(replyBytes, replyIds).positions.size;
    const within = (ms: number) => (ms <= LONG_TASK_MS ? `within the ${LONG_TASK_MS} ms task` : `OVER the ${LONG_TASK_MS} ms task`);
    console.log(`flat layout main thread, ${concepts} concepts: model task ${modelMs.toFixed(1)} ms (${within(modelMs)}, ${modelBytes.byteLength} bytes), request task ${requestMs.toFixed(1)} ms (${within(requestMs)}), reply task ${replyMs.toFixed(1)} ms (${within(replyMs)}, ${replyBytes.byteLength} reply bytes); median of ${RUNS}`);
    expect(modelMs, "the model task").toBeLessThanOrEqual(MODEL_TASK_BOUND_MS);
    expect(requestMs, "the request task").toBeLessThanOrEqual(REQUEST_TASK_BOUND_MS);
    expect(replyMs, "the reply task").toBeLessThanOrEqual(REPLY_TASK_BOUND_MS);
  });
});
