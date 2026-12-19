/** An open branch as the dial painter draws it, from the places Rust sets its concepts out at (`src-tauri/crates/map-layout/src/radial/dial.rs`). */
import type { DialReply } from "@/shared/lib/open-vault/view-layout/branch-layout-wire";

import type { DialCluster, DialItem, DialModel, DialScene, DialTokens, Point } from "../dial-shapes";
import { ladderStep } from "../rings";

/** Between the rows of a branch's names, in pitches. */
export const BRANCH_ROW_PITCH = 2;

/** The painter's scene of `reply`, whose ids are the concepts of `model`. O(concepts). */
export function branchScene(reply: DialReply, model: DialModel, tokens: Pick<DialTokens, "pitch" | "orphanPitch">): DialScene {
  const { pitch } = tokens;
  const positions = new Map<string, Point>();
  const itemById = new Map<string, DialItem>();
  const clusters = reply.clusters.map((cluster): DialCluster => {
    const { domainId, chip } = cluster;
    positions.set(domainId, chip);
    const items = cluster.items.map(({ id, x, y }): DialItem => {
      const direct = id === null;
      const item: DialItem = {
        id: id ?? `${domainId}::direct`,
        direct,
        x,
        y,
        elementIds: direct ? model.domainById.get(domainId)!.directElementIds : model.capabilityById.get(id)!.elementIds,
        elementPitch: pitch,
      };
      if (!direct) positions.set(item.id, { x, y });
      itemById.set(item.id, item);
      return item;
    });
    return {
      domainId,
      step: ladderStep(model.dependents.get(domainId) ?? 0),
      angle: 0,
      chip,
      footprint: cluster.footprint,
      branchPair: cluster.pair,
      branchCorridorX: cluster.corridorX,
      branchSide: cluster.side,
      items,
    };
  });
  for (const { id, x, y } of reply.places) positions.set(id, { x, y });
  return {
    branches: true,
    branchPreviewRows: reply.previewRows,
    order: [...model.order],
    rings: [],
    clusters,
    clusterByDomain: new Map(clusters.map((cluster) => [cluster.domainId, cluster])),
    itemById,
    orphans: { ids: model.orphanIds.filter((id) => id !== model.projectId).sort(), centre: reply.orphans.centre, pitch: tokens.orphanPitch * pitch, radius: reply.orphans.radius },
    axisAngle: 0,
    extent: reply.extent,
    positions,
    medianElementPitch: pitch,
    memory: { order: [...model.order], radiusByStep: new Map(), angleById: new Map(), itemOrder: new Map() },
  };
}
