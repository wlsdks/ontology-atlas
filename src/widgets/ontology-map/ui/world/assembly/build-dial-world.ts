import type { MapModelSource } from "../../../model/map-model";
import type { DialModel, DialWorld, DialWorldInput } from "../../../dial/dial-shapes";
import { domainTitleBlocks, hubBlockReachPx } from "../../../flat-graph/names/titles";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "../../../flat-graph/flat-layout-request";
import { flatGraphPins, flatGraphScene, holdMainProject, settleFlatGraph } from "../../../flat-graph/scene";
import { awaitStep, type LayoutSteps } from "../lifecycle/run-steps-sliced";
import { labelFontFamily } from "../../../render/labels";
import type { FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";
import type { OntologyMapEdge, OntologyMapNode } from "../../OntologyMap";

/** Where a Flat layout comes from: Rust in the app, the program beside the tests, which answers at once. */
export type WorldFlatSource = (...request: Parameters<FlatLayoutSource>) => Promise<FlatLayoutReply> | FlatLayoutReply;

/**
 * The Flat graph of the map's concepts, on the model `mapModelSource` answers for them, laid out by
 * `flatLayoutSource`, the steps waiting for each reply; null for a map of concepts without a domain. A map of only a
 * project is one disc and its name.
 */
export function* buildDialWorld(
  nodes: readonly OntologyMapNode[],
  edges: readonly OntologyMapEdge[],
  input: DialWorldInput,
  placeDial: ((model: DialModel) => DialModel) | null,
  flatLayoutSource: WorldFlatSource,
  mapModelSource: MapModelSource): LayoutSteps<DialWorld | null> {
  if (!nodes.some((n) => n.kind === "domain") && !(nodes.length > 0 && nodes.every((n) => n.kind === "project"))) return null;
  const answered = mapModelSource(nodes, edges);
  const built = answered instanceof Promise ? yield* awaitStep(answered) : answered;
  yield;
  const model = holdMainProject(input.folder, placeDial ? placeDial(built) : built);
  const overtaken = input.runningLayout?.ended();
  if (overtaken) yield* awaitStep(overtaken);
  else yield;
  const paint = input.graph.paint;
  const face = labelFontFamily();
  const title = { model, tokens: paint, labels: input.labels, measureText: input.measureText, fontFamily: face };
  const titles = domainTitleBlocks(title);
  yield;
  const compactTitles = domainTitleBlocks(title, "name");
  yield;
  const frame = { areaPx: input.graphAreaPx ?? null, titles, compactTitles, capDiscPx: paint.capDiscMaxPx, hubPx: hubBlockReachPx({ model, tokens: paint }) };
  const request = toFlatLayoutRequest(model, input.graph.layout, flatGraphPins(input.folder, model, face, input.settling, input.shownNames), frame);
  const answer = input.runningLayout?.answered(request) ?? flatLayoutSource(request);
  let reply: FlatLayoutReply;
  if (answer instanceof Promise) {
    input.runningLayout?.asked(request, answer, (settled) => {
      if (settled.outcome === "settled") settleFlatGraph(input.folder, model, fromFlatLayoutReply(settled, model), "settled", face);
    });
    reply = yield* awaitStep(answer);
  } else reply = answer;
  const scene = flatGraphScene(model.order, input.graph.layout, fromFlatLayoutReply(reply, model));
  const pad = paint.domainNamePx;
  return { model, scene, overviewPadPx: { left: pad, right: pad, top: pad, bottom: pad }, labels: input.labels };
}
