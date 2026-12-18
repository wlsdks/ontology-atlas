import { useSyncExternalStore } from "react";
import type { ChangeBaseline, FirstChangeBaseline } from "@/shared/lib/open-vault/graph-protocol";
import type { DataSourceMode } from "@/shared/lib/vault-folder/data-source-mode";
import type { KnowledgeGraphNode } from "../../../model";
import { baselineMatchesGraph, readBaseline, readFirstForm } from "./change-baseline-persist";

const PERSIST_KEY_PREFIX = "demo:change-baseline:v2:";
const FIRST_FORM_KEY_PREFIX = "demo:change-baseline:v1:";
const UNSCOPED_FIRST_FORM_KEY = "demo:change-baseline:v1";

let baselineScope: string | null = null;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function keysStartingWith(store: Storage, prefix: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
}

function warnUnsaved(payload: string, error: unknown): void {
  console.warn(
    `[change-baseline] The review baseline (${payload.length} characters) was not saved, so it lasts until this page reloads.`,
    error,
  );
}

/**
 * Renews every baseline stored in the first form, through `renew` since Rust makes a signature. One
 * that is not renewed keeps its place and is tried at the next start.
 */
export async function renewFirstForms(renew: (first: FirstChangeBaseline) => Promise<ChangeBaseline>): Promise<void> {
  const store = storage();
  if (!store) return;
  store.removeItem(UNSCOPED_FIRST_FORM_KEY);
  for (const key of keysStartingWith(store, FIRST_FORM_KEY_PREFIX)) {
    const target = `${PERSIST_KEY_PREFIX}${key.slice(FIRST_FORM_KEY_PREFIX.length)}`;
    const first = store.getItem(target) === null ? readFirstForm(store.getItem(key)) : null;
    const payload = first && JSON.stringify(await renew(first));
    store.removeItem(key);
    if (payload === null || store.getItem(target) !== null) continue;
    try {
      store.setItem(target, payload);
    } catch (error) {
      warnUnsaved(payload, error);
    }
  }
}

function persistBaseline(kept: ChangeBaseline): void {
  const store = storage();
  if (!store || baselineScope === null) return;
  const key = `${PERSIST_KEY_PREFIX}${baselineScope}`;
  const payload = JSON.stringify(kept);
  try {
    store.setItem(key, payload);
    return;
  } catch {
    // Other folders' baselines give way only when storage refuses this one.
    for (const other of keysStartingWith(store, PERSIST_KEY_PREFIX)) if (other !== key) store.removeItem(other);
  }
  try {
    store.setItem(key, payload);
  } catch (error) {
    // The previous save would otherwise come back after a reload as if it were this one.
    store.removeItem(key);
    warnUnsaved(payload, error);
  }
}

/**
 * Module singleton read through `useSyncExternalStore`, so it survives client navigation and,
 * via localStorage, reloads. SSR-safe: starts null with no browser access at load.
 */
let baseline: ChangeBaseline | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function setChangeBaselineScope(scope: string): void {
  if (baselineScope === scope) return;
  baselineScope = scope;
  if (baseline !== null) {
    baseline = null;
    emit();
  }
}

/** Keeps `marked` as this folder's baseline, over any it had. */
export function keepChangeBaseline(marked: ChangeBaseline): void {
  baseline = marked;
  persistBaseline(marked);
  emit();
}

/** Restores only a baseline that overlaps the graph and never overwrites one; true skips auto-mark. */
export function restorePersistedBaseline(
  nodes: readonly Pick<KnowledgeGraphNode, "id">[],
): boolean {
  const store = storage();
  if (!store || baseline !== null || baselineScope === null) return false;
  const stored = readBaseline(store.getItem(`${PERSIST_KEY_PREFIX}${baselineScope}`));
  if (!stored || !baselineMatchesGraph(stored, nodes)) return false;
  baseline = stored;
  emit();
  return true;
}

export function getChangeBaseline(): ChangeBaseline | null {
  return baseline;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function useChangeBaseline(): ChangeBaseline | null {
  return useSyncExternalStore(subscribe, getChangeBaseline, () => null);
}

/** Auto-mark once a local vault loads with nodes; the caller does it once per mount so Clear sticks. */
export function shouldAutoMarkBaseline(input: {
  mode: DataSourceMode;
  hasBaseline: boolean;
  nodeCount: number;
}): boolean {
  return input.mode === "local" && !input.hasBaseline && input.nodeCount > 0;
}
