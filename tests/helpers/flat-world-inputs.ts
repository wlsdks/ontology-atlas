import { readFileSync } from "node:fs";

import type { FlatLayoutSource } from "../../src/shared/lib/open-vault/flat-layout-client";
import { decodeFlatLayoutReply, encodeFlatLayoutRequest } from "../../src/shared/lib/open-vault/flat-layout-wire";

import { askLayoutProgram } from "../../scripts/design/look/layout-program.mjs";
import type { DialLabels, DialMemory, DialWorldInput } from "../../src/widgets/ontology-map/dial/dial-shapes";
import { resolveDialTokens } from "../../src/widgets/ontology-map/dial/tokens";
import { resolveFlatGraphTokens } from "../../src/widgets/ontology-map/flat-graph/tokens";
import type { OntologyMapTokens } from "../../src/widgets/ontology-map/tokens/read-map-tokens";

const css = new Map<string, string>();
for (const file of ["app/styles/map-graph-tokens.css", "app/styles/tokens.css", "app/styles/base-map-tokens.css", "app/styles/map-dial-tokens.css"]) {
  for (const m of readFileSync(file, "utf8").matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!css.has(m[1]!)) css.set(m[1]!, m[2]!.trim());
}
const graph = resolveFlatGraphTokens((v) => css.get(v) ?? "");
const dialTokens = resolveDialTokens((v) => (v === "--map-panel-text-primary" ? "#f4f4f8" : css.get(v) ?? ""));
const labels: DialLabels = {
  units: (c, e) => `${c} capabilities · ${e} elements`, stale: (n) => `${n} stale`, orphans: (n) => `${n} unplaced`, more: (n) => `+${n}`,
  ring: () => "", reading: () => "", settling: () => "", linksShown: () => "",
};

/** The map tokens a world build reads. */
export const flatMapTokens = {
  radiusProject: 20, radiusDomain: 14, radiusCapability: 8, radiusElement: 5,
  layoutRingDomain: 250, layoutRingCapability: 145, layoutRingElement: 90,
  edgeBowContains: 70, edgeBowDepends: 92, edgeBlendContains: 0.46, edgeBlendDepends: 0.62, starCount: 2,
} as unknown as OntologyMapTokens;

/** The dial input of the app's Flat map, its tokens read from the shipped styles. */
export const flatDialInput = (memory: DialMemory | null): DialWorldInput => ({
  graph, graphAreaPx: { width: 1600, height: 900 }, labels, tokens: dialTokens, rememberOrder: true, memory,
  measureText: (text, font) => text.length * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12) * 0.6,
});

/** The app's Rust layout, through `site-data layout`, as the faked runtime answers the map. */
export const layoutProgramSource: FlatLayoutSource = async (request) => {
  const { bytes, ids } = encodeFlatLayoutRequest(request);
  return decodeFlatLayoutReply(await askLayoutProgram(bytes), ids);
};
