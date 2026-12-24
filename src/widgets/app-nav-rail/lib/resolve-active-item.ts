import {
  resolveActiveNavDestination,
  type AppNavDestinationId as AppNavRailItemId,
} from "@/shared/lib/navigation/nav-destination";

export type { AppNavRailItemId };

/** The tile an address lights. Domains has none of its own: it opens from Map's View menu, so Map stays lit. */
export function resolveActiveNavRailItem(pathname: string): AppNavRailItemId | null {
  const destination = resolveActiveNavDestination(pathname);
  return destination === "projects" ? "map" : destination;
}
