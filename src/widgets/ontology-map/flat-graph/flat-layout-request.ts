import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { FlatLayoutReply, FlatLayoutRequest, FlatLayoutWireTokens } from "@/shared/lib/open-vault/flat-layout-wire";

import type { DialModel, Point } from "../dial/dial-shapes";
import {
  directItemId,
  type FittedLayout,
  type FlatGraphCluster,
  type FlatGraphFrame,
  type FlatGraphItem,
  type FlatGraphLayoutTokens,
  type RememberedPins,
} from "./flat-graph-shapes";

/** Every token the layout reads; a token object with more keys sends only these. */
function wireTokens(tokens: FlatGraphLayoutTokens): FlatLayoutWireTokens {
  return {
    capSpacing: tokens.capSpacing,
    domainClearance: tokens.domainClearance,
    clusterGap: tokens.clusterGap,
    hubClearance: tokens.hubClearance,
    aspect: tokens.aspect,
    elementPitch: tokens.elementPitch,
    elementHole: tokens.elementHole,
    orphanPitch: tokens.orphanPitch,
    flowWeight: tokens.flowWeight,
    anchorWeight: tokens.anchorWeight,
    anchorReach: tokens.anchorReach,
    domainIterations: tokens.domainIterations,
    capabilityIterations: tokens.capabilityIterations,
    relaxRounds: tokens.relaxRounds,
    titleDropPx: tokens.titleDropPx,
    titleHalfPx: tokens.titleHalfPx,
  };
}

/**
 * The layout request for the map the world build is about to draw: the model's domains, their
 * capabilities with their elements (a capability the model does not describe has none), flows,
 * dependencies and orphans, the domain order, tokens, frame and the session's pins. O(D + C + E +
 * flows + dependencies + pins).
 */
export function toFlatLayoutRequest(
  model: DialModel,
  order: readonly string[],
  tokens: FlatGraphLayoutTokens,
  pins: RememberedPins | null,
  frame: FlatGraphFrame | null,
  number: number,
): FlatLayoutRequest {
  const capabilities = model.domains.flatMap((d) => d.capabilityIds.map((id) => ({ id, elementIds: model.capabilityById.get(id)?.elementIds ?? [] })));
  return {
    requestNumber: number,
    tokens: wireTokens(tokens),
    frame: frame && { areaPx: frame.areaPx, titles: frame.titles, compactTitles: frame.compactTitles, capDiscPx: frame.capDiscPx, hubPx: frame.hubPx },
    model: {
      projectId: model.projectId,
      domains: model.domains.map((d) => ({ id: d.id, capabilityIds: d.capabilityIds, directElementIds: d.directElementIds })),
      capabilities,
      flows: model.flows.map((f) => ({ a: f.a, b: f.b, total: f.total })),
      capabilityDependencies: model.capabilityDependencies,
      orphanIds: model.orphanIds,
    },
    order,
    pins: pins && { positions: pins.positions, seeds: pins.seeds, compactTitles: pins.compactTitles, fittedAt: pins.fittedAt ?? null },
  };
}

/** Every concept a request asks the layout to place: its project, domains, capabilities, their elements and the orphans. */
function* requestedConcepts({ projectId, domains, capabilities, orphanIds }: FlatLayoutRequest["model"]): Generator<string> {
  if (projectId !== null) yield projectId;
  for (const d of domains) {
    yield d.id;
    yield* d.directElementIds;
  }
  for (const c of capabilities) {
    yield c.id;
    yield* c.elementIds;
  }
  yield* orphanIds;
}

/**
 * The layout a reply to `request` describes, in the shape the scene reads: positions in placement
 * order, each cluster centred on its domain's position, direct items under `directItemId`. Points
 * are copied: one kept reply answers the map and the morph alike. A reply that leaves a requested
 * concept unplaced is `layout-malformed`. O(positions + items + elements).
 */
export function fromFlatLayoutReply(reply: FlatLayoutReply, request: FlatLayoutRequest): FittedLayout {
  const positions = new Map<string, Point>();
  for (const [id, at] of reply.positions) positions.set(id, { x: at.x, y: at.y });
  for (const id of requestedConcepts(request.model)) {
    if (!positions.has(id)) throw codedFailure("layout-malformed", "a requested concept has no position");
  }
  const itemAt = new Map<string, Point>();
  const clusters: FlatGraphCluster[] = reply.clusters.map((c) => {
    const items: FlatGraphItem[] = c.items.map((it) => {
      const id = it.id ?? directItemId(c.domainId);
      itemAt.set(id, { x: it.x, y: it.y });
      return { id, domainId: c.domainId, direct: it.id === null, elementIds: [...it.elementIds] };
    });
    const centre = positions.get(c.domainId);
    if (!centre) throw codedFailure("layout-malformed", "a cluster's domain has no position");
    return { domainId: c.domainId, centre, footprint: c.footprint, items };
  });
  const layout: FittedLayout = {
    positions,
    itemAt,
    clusters,
    clusterByDomain: new Map(clusters.map((c) => [c.domainId, c])),
    orphanIds: [...reply.orphanIds],
    extent: { ...reply.extent },
    compactTitles: reply.compactTitles,
  };
  if (reply.fittedAt) layout.fittedAt = { ...reply.fittedAt };
  return layout;
}
