import type { HexBoardLayout } from "./hex-board";
import { HexRouter, type HexLattice, type HexRoute } from "./hex-router";

/** Every canal routed at once with the board's canal penalty, the order the map lays them in slices. */
export function layCanals(
  layout: HexBoardLayout,
  lattice: HexLattice,
  blocked: Uint8Array | null,
  limit: number,
): (HexRoute & { count: number; twoWay: boolean })[] {
  const router = new HexRouter(lattice, 1.8, blocked);
  const regionById = new Map(layout.regions.map((r) => [r.domainId, r] as const));
  const out: (HexRoute & { count: number; twoWay: boolean })[] = [];
  for (const canal of layout.canals) {
    if (out.length >= limit) break;
    const a = regionById.get(canal.fromDomain);
    const b = regionById.get(canal.toDomain);
    if (!a || !b) continue;
    const route = router.route([a.domainId, ...a.capabilityIds], [b.domainId, ...b.capabilityIds], `${a.domainId}>${b.domainId}`);
    if (route) out.push({ ...route, count: canal.count, twoWay: canal.twoWay });
  }
  return out;
}
