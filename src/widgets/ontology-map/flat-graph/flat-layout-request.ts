import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { FlatLayoutRequest } from "@/shared/lib/open-vault/flat-layout-client";
import type { FlatLayoutReply, FlatLayoutWireTokens } from "@/shared/lib/open-vault/flat-layout-wire";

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
    projectChannelPx: tokens.projectChannelPx,
    projectBlockAirPx: tokens.projectBlockAirPx,
    projectHeldPx: tokens.projectHeldPx,
  };
}

/**
 * The layout request for the map the world build is about to draw: the graph its model was made of,
 * which Rust reads the same model from, the tokens, the frame and the session's pins. O(1).
 */
export function toFlatLayoutRequest(
  model: DialModel,
  tokens: FlatGraphLayoutTokens,
  pins: RememberedPins | null,
  frame: FlatGraphFrame | null,
): FlatLayoutRequest {
  return {
    about: model.about,
    only: model.only,
    tokens: wireTokens(tokens),
    frame: frame && { areaPx: frame.areaPx, titles: frame.titles, compactTitles: frame.compactTitles, capDiscPx: frame.capDiscPx, hubPx: frame.hubPx },
    pins: pins && { positions: pins.positions, seeds: pins.seeds, compactTitles: pins.compactTitles, fittedAt: pins.fittedAt ?? null, names: pins.names ?? [] },
  };
}

/** Every concept a layout of `model` places. */
function* placedConcepts({ projects, domainOf }: DialModel): Generator<string> {
  for (const { id } of projects) yield id;
  yield* domainOf.keys();
}

/**
 * The layout a reply about `model` describes, in the shape the scene reads: positions in placement
 * order, each cluster centred on its domain's position, direct items under `directItemId`. Points
 * are copied: one kept reply answers the map and the morph alike. A reply that leaves one of the
 * model's concepts unplaced is `layout-malformed`. O(positions + items + elements).
 */
export function fromFlatLayoutReply(reply: FlatLayoutReply, model: DialModel): FittedLayout {
  const positions = new Map<string, Point>();
  for (const [id, at] of reply.positions) positions.set(id, { x: at.x, y: at.y });
  for (const id of placedConcepts(model)) {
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
  if (reply.crowded.length > 0) layout.crowded = [...reply.crowded];
  if (reply.fittedAt) layout.fittedAt = { ...reply.fittedAt };
  return layout;
}
