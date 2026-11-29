import type { HomeSearch } from "@/shared/lib/navigation/screen-searches";

/**
 * INDEX expanded or collapsed state: URL `?index=` (deep-link intent) wins over the stored
 * preference, which wins over the "expanded" default. Pure
 * so the merge is testable without HomePage.
 */

export type IndexPanelState = NonNullable<HomeSearch["index"]>;

export function resolveIndexPanelState(
  urlState: IndexPanelState | null,
  storedState: IndexPanelState | null,
): IndexPanelState {
  return urlState ?? storedState ?? "expanded";
}
