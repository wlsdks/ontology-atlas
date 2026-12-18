import { askRustForMapModel, type MapModelSource } from "../../../model/map-model";
import { dialOverviewPad } from "../../../dial/fit";
import { layoutDial } from "../../../dial/layout";
import type { DialModel, DialWorld, DialWorldInput } from "../../../dial/dial-shapes";
import { domainTitleBlocks, hubBlockReachPx } from "../../../flat-graph/names/titles";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "../../../flat-graph/flat-layout-request";
import { flatGraphPins, flatGraphScene, settleFlatGraph } from "../../../flat-graph/scene";
import { awaitStep, type LayoutSteps } from "../lifecycle/run-steps-sliced";
import { labelFontFamily } from "../../../render/labels";
import type { FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { OntologyMapEdge, OntologyMapNode } from "../../OntologyMap";

/**
 * The dial world of the map's concepts, on the model `mapModelSource` answers for them. With graph
 * tokens and a layout source the Flat graph is laid out by that source, the steps waiting for its
 * reply; without one it is drawn as the dial.
 */
export function* buildDialWorld(
  nodes: readonly OntologyMapNode[],
  edges: readonly OntologyMapEdge[],
  input: DialWorldInput,
  placeDial: ((model: DialModel) => DialModel) | null,
  flatLayoutSource: FlatLayoutSource | null = null,
  mapModelSource: MapModelSource = askRustForMapModel): LayoutSteps<DialWorld | null> {
  if (!nodes.some((n) => n.kind === "domain")) return null;
  const answered = mapModelSource(nodes, edges);
  const built = answered instanceof Promise ? yield* awaitStep(answered) : answered;
  yield;
  const model = placeDial ? placeDial(built) : built;
  if (input.graph && flatLayoutSource) {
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
    const request = toFlatLayoutRequest(model, input.graph.layout, flatGraphPins(model, face), frame);
    let reply = input.runningLayout?.answered(request) ?? null;
    if (reply === null) {
      const answer = flatLayoutSource(request);
      input.runningLayout?.asked(request, answer, (settled) => {
        if (settled.outcome === "settled") settleFlatGraph(model, fromFlatLayoutReply(settled, model), "settled", face);
      });
      reply = yield* awaitStep(answer);
    }
    const scene = flatGraphScene(model.order, input.graph.layout, fromFlatLayoutReply(reply, model));
    const pad = paint.domainNamePx;
    return { model, scene, overviewPadPx: { left: pad, right: pad, top: pad, bottom: pad }, labels: input.labels };
  }
  const scene = layoutDial(model, model.order, input.tokens, input.memory);
  return { model, scene, overviewPadPx: dialOverviewPad(scene, model, input.labels, input.measureText, input.tokens) };
}
