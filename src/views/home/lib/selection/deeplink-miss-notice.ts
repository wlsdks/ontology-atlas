/**
 * Decides whether an unresolved `?p=` deep link shows the "not found" toast. A kind-prefixed slug
 * can never be a project slug (no `:`), so it notifies at once; a bare slug waits for the project
 * list, but only for a grace window, or a stuck load keeps the miss silent forever. A selection
 * that resolved earlier and then vanished (undone, deleted, renamed elsewhere) is no broken link: it
 * deselects. A concept this screen has just made is not in the folder's last reading yet, so it waits.
 */

export type DeeplinkMissDecision =
  | { action: "none" }
  | { action: "notify-now" }
  | { action: "notify-after-grace" }
  | { action: "deselect" };

export interface DeeplinkMissDecisionInput {
  selectedSlug: string | null;
  hasOntologyMatch: boolean;
  hasProjectMatch: boolean;
  projectsLoaded: boolean;
  sourceReady: boolean;
  resolvedBefore: boolean;
  justMade: boolean;
}

export function resolveDeeplinkMissDecision({
  selectedSlug,
  hasOntologyMatch,
  hasProjectMatch,
  projectsLoaded,
  sourceReady,
  resolvedBefore,
  justMade,
}: DeeplinkMissDecisionInput): DeeplinkMissDecision {
  if (!selectedSlug) return { action: "none" };
  if (hasOntologyMatch || hasProjectMatch) return { action: "none" };
  if (!sourceReady) return { action: "none" };
  if (resolvedBefore) return { action: "deselect" };

  if (justMade) return { action: "notify-after-grace" };

  const isKindPrefixed = selectedSlug.includes(":");
  if (isKindPrefixed || projectsLoaded) return { action: "notify-now" };

  return { action: "notify-after-grace" };
}
