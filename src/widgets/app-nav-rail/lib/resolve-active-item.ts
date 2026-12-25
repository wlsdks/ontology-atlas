import { litTileOf, type RailDestinationId } from "@/shared/config/destinations";
import { resolveActiveNavDestination } from "@/shared/lib/navigation/nav-destination";

/** The tile an address lights: its destination's own, or the one that destination opens from. */
export function resolveActiveNavRailItem(pathname: string): RailDestinationId | null {
  const destination = resolveActiveNavDestination(pathname);
  return destination && litTileOf(destination);
}
