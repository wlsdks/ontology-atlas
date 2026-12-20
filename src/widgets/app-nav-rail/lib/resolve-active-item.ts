import {
  resolveActiveNavDestination,
  type AppNavDestinationId,
} from "@/shared/lib/navigation/nav-destination";

export type AppNavRailItemId = AppNavDestinationId;

/**
 * The tile the rail marks for an address: the shared ladder (`resolveActiveNavDestination`), except
 * that Agent setup (`/agents`) on a rail without its own tile marks the Agents tile (`workStatus`),
 * whose board opens it, so a codebase folder's setup never leaves the rail with no tile selected.
 */
export function resolveActiveNavRailItem(
  pathname: string,
  visible: ReadonlySet<AppNavRailItemId> | null = null,
): AppNavRailItemId | null {
  const id = resolveActiveNavDestination(pathname);
  if ((id === "agents" || id === "mcp") && visible && !visible.has("agents") && visible.has("workStatus")) return "workStatus";
  return id;
}
