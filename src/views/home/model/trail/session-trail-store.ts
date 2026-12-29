import { useSyncExternalStore } from "react";

import { appendFootprintVisit } from "../../lib/trail/footprint-trail";

/**
 * The visited trail for the app session: module state, so leaving the map for another destination
 * and coming back keeps the walk, while a reload starts fresh. It holds one folder's walk; another
 * folder replaces it. Nothing here is written to disk.
 */
interface SessionTrail {
  scope: string | null;
  steps: readonly string[];
  /** When each concept was last opened, epoch ms. */
  visitedAt: ReadonlyMap<string, number>;
}

const NO_STEPS: readonly string[] = Object.freeze([]);
const NEVER_VISITED: ReadonlyMap<string, number> = new Map();
const NO_TRAIL: Pick<SessionTrail, "steps" | "visitedAt"> = { steps: NO_STEPS, visitedAt: NEVER_VISITED };

let sessionTrail: SessionTrail = { scope: null, ...NO_TRAIL };
const listeners = new Set<() => void>();

function publish(next: SessionTrail) {
  sessionTrail = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readSessionTrail(): SessionTrail {
  return sessionTrail;
}

/** "switched" when the store held another folder's walk, which it drops. */
export function adoptSessionTrailScope(scope: string): "same" | "switched" | "first" {
  if (sessionTrail.scope === scope) return "same";
  const previous = sessionTrail.scope;
  publish({ scope, ...NO_TRAIL });
  return previous === null ? "first" : "switched";
}

export function visitSessionTrail(scope: string, nodeId: string) {
  const { steps, visitedAt } = sessionTrail.scope === scope ? sessionTrail : NO_TRAIL;
  if (steps.at(-1) === nodeId) return;
  publish({ scope, steps: appendFootprintVisit(steps, nodeId), visitedAt: new Map(visitedAt).set(nodeId, Date.now()) });
}

export function clearSessionTrail(scope: string) {
  if (sessionTrail.scope !== scope || sessionTrail.steps.length === 0) return;
  publish({ scope, ...NO_TRAIL });
}

/** The open folder's steps, oldest first, revisits included, and when each was last opened; empty for any other folder. */
export function useSessionTrail(scope: string | null): Pick<SessionTrail, "steps" | "visitedAt"> {
  const trail = useSyncExternalStore(subscribe, readSessionTrail, readSessionTrail);
  return scope !== null && trail.scope === scope ? trail : NO_TRAIL;
}
