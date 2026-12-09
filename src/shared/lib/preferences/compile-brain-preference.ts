import { useCallback, useSyncExternalStore } from "react";

import { notifyPreferenceChange, subscribeToPreferenceChange } from "./preference-storage/preference-change-event";

/**
 * Which brain the Wiki's Compile runs on when this computer offers two: a default the person can
 * change (decision of 2026-09-06), read by the Wiki and by the settings sheet alike. Per machine,
 * beside the chat width and the local endpoint. `.claude/rules/surfaces.md` splits storage three
 * ways and a preference is the localStorage third: it is not a fact about the folder (that would
 * be a second canonical store), and it is not a secret.
 */
export type CompileBrain = "agent" | "local";

export const COMPILE_BRAIN_STORAGE_KEY = "ontology-atlas:compile-brain";

/**
 * What runs when both are offered and nobody has chosen: the coding agent opens the formats the
 * runner cannot, so an unanswered folder gets the brain that can finish more of the job.
 */
export const DEFAULT_COMPILE_BRAIN: CompileBrain = "agent";

export function readStoredCompileBrain(storage: Storage): CompileBrain | null {
  try {
    const raw = storage.getItem(COMPILE_BRAIN_STORAGE_KEY);
    return raw === "agent" || raw === "local" ? raw : null;
  } catch {
    // A browser with site data blocked has no preference, which is a real answer.
    return null;
  }
}

export function writeStoredCompileBrain(storage: Storage, brain: CompileBrain): void {
  try {
    storage.setItem(COMPILE_BRAIN_STORAGE_KEY, brain);
  } catch {
    // Failing to remember is not failing to run.
  }
}

export function clearStoredCompileBrain(storage: Storage): void {
  try {
    storage.removeItem(COMPILE_BRAIN_STORAGE_KEY);
  } catch {
    // As above.
  }
}

/** The stored choice on this machine, or `null` when nobody has chosen or there is no window. */
function readStored(): CompileBrain | null {
  if (typeof window === "undefined") return null;
  return readStoredCompileBrain(window.localStorage);
}

/** The brain Compile starts on when both are offered: the stored choice, else the default. */
export function readCompileBrain(): CompileBrain {
  return readStored() ?? DEFAULT_COMPILE_BRAIN;
}

/** Stores `brain` and tells every reader, the Wiki's picker and the settings sheet alike. */
export function chooseCompileBrain(brain: CompileBrain): void {
  if (typeof window === "undefined") return;
  writeStoredCompileBrain(window.localStorage, brain);
  notifyPreferenceChange();
}

/** Drops the stored choice, so the default decides again. */
export function forgetCompileBrain(): void {
  if (typeof window === "undefined") return;
  clearStoredCompileBrain(window.localStorage);
  notifyPreferenceChange();
}

/** The server has no storage; nobody has chosen there. */
function serverSnapshot(): CompileBrain | null {
  return null;
}

/**
 * The stored choice as an external value.
 *
 * `useSyncExternalStore` for the same reason `use-chat-width.ts` gives: reading disk into
 * `setState` after mount paints the default first and then corrects itself, and it
 * disagrees with static export's first HTML.
 */
export function useCompileBrainChoice(): {
  stored: CompileBrain | null;
  choose: (brain: CompileBrain) => void;
  forget: () => void;
} {
  const stored = useSyncExternalStore(subscribeToPreferenceChange, readStored, serverSnapshot);
  const choose = useCallback((brain: CompileBrain) => chooseCompileBrain(brain), []);
  const forget = useCallback(() => forgetCompileBrain(), []);
  return { stored, choose, forget };
}

/** The brain the settings sheet shows: what Compile starts on when both are offered. */
export function useCompileBrain(): CompileBrain {
  return useSyncExternalStore(subscribeToPreferenceChange, readCompileBrain, () => DEFAULT_COMPILE_BRAIN);
}
