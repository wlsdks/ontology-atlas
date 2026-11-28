import type { AppAddress } from "@/shared/lib/navigation/app-address";

/** The map with a project selected (`?p=<slug>`); `/topology/` explicitly, so the link never lands on the ontology view. */
export function topologyProjectAddress(slug: string): AppAddress {
  return { to: "/$locale/topology/", search: { p: slug } };
}

/** The project's own node (`project:<slug>`), which opens the inspector with code evidence. */
export function topologyProjectNodeAddress(slug: string): AppAddress {
  return { to: "/$locale/topology/", search: { p: `project:${slug}` } };
}

/** Focus mode on a non-project node; `?p=` is the vault slug. */
export function topologyFocusAddress(nodeId: string): AppAddress {
  return { to: "/$locale/topology/", search: { mode: "focus", p: nodeId } };
}
