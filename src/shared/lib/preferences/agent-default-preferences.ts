import { useSyncExternalStore } from "react";

import { createStoredSnapshot } from "./preference-storage/stored-snapshot";

/**
 * The tool and model a new conversation starts on, and the tool automations run on, when a folder
 * has no choice of its own. `automatic` keeps the app's own pick: the first tool that is ready.
 * A default that is not ready on this computer is passed over, never forced.
 */
export const AUTOMATIC = "automatic";

export interface AgentDefaults {
  conversation: { runtime: string; model: string };
  automations: { runtime: string };
}

export const AGENT_DEFAULTS_KEY = "ontology-atlas:agent-defaults:v1";

export const DEFAULT_AGENT_DEFAULTS: AgentDefaults = Object.freeze({
  conversation: Object.freeze({ runtime: AUTOMATIC, model: AUTOMATIC }),
  automations: Object.freeze({ runtime: AUTOMATIC }),
});

const CHANGE_EVENT = "ontology-atlas:agent-defaults-change";

const choiceOf = (value: unknown): string =>
  typeof value === "string" && value.trim().length > 0 ? value : AUTOMATIC;

function parseAgentDefaults(raw: string | null): AgentDefaults {
  if (!raw) return DEFAULT_AGENT_DEFAULTS;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return DEFAULT_AGENT_DEFAULTS;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return DEFAULT_AGENT_DEFAULTS;
  const record = value as { conversation?: unknown; automations?: unknown };
  const conversation = (record.conversation && typeof record.conversation === "object" ? record.conversation : {}) as {
    runtime?: unknown;
    model?: unknown;
  };
  const automations = (record.automations && typeof record.automations === "object" ? record.automations : {}) as {
    runtime?: unknown;
  };
  const runtime = choiceOf(conversation.runtime);
  return {
    // A model belongs to one tool, so a model without a chosen tool means nothing.
    conversation: { runtime, model: runtime === AUTOMATIC ? AUTOMATIC : choiceOf(conversation.model) },
    automations: { runtime: choiceOf(automations.runtime) },
  };
}

function rawValue(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AGENT_DEFAULTS_KEY);
  } catch {
    return null;
  }
}

const snapshot = createStoredSnapshot(AGENT_DEFAULTS_KEY, DEFAULT_AGENT_DEFAULTS, () => parseAgentDefaults(rawValue()));

export function readAgentDefaults(): AgentDefaults {
  return snapshot();
}

const isDefault = (value: AgentDefaults) =>
  value.conversation.runtime === AUTOMATIC
  && value.conversation.model === AUTOMATIC
  && value.automations.runtime === AUTOMATIC;

function announce(): void {
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

function writeAgentDefaults(next: AgentDefaults): void {
  if (typeof window === "undefined") return;
  const value = parseAgentDefaults(JSON.stringify(next));
  try {
    // Nothing stored and "everything automatic" read the same; an empty key keeps the store clean.
    if (isDefault(value)) window.localStorage.removeItem(AGENT_DEFAULTS_KEY);
    else window.localStorage.setItem(AGENT_DEFAULTS_KEY, JSON.stringify(value));
  } catch {
    // Storage refused: the choice lasts until the window reloads at most.
  }
  announce();
}

/** A new tool starts on its own model choice: model ids belong to one tool. */
export function writeConversationRuntimeDefault(runtime: string): void {
  const current = readAgentDefaults();
  writeAgentDefaults({ ...current, conversation: { runtime: choiceOf(runtime), model: AUTOMATIC } });
}

export function writeConversationModelDefault(model: string): void {
  const current = readAgentDefaults();
  writeAgentDefaults({ ...current, conversation: { ...current.conversation, model: choiceOf(model) } });
}

export function writeAutomationsRuntimeDefault(runtime: string): void {
  const current = readAgentDefaults();
  writeAgentDefaults({ ...current, automations: { runtime: choiceOf(runtime) } });
}

export function resetAgentDefaults(): void {
  writeAgentDefaults(DEFAULT_AGENT_DEFAULTS);
}

export function subscribeToAgentDefaults(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === AGENT_DEFAULTS_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const serverSnapshot = () => DEFAULT_AGENT_DEFAULTS;

export function useAgentDefaults(): AgentDefaults {
  return useSyncExternalStore(subscribeToAgentDefaults, readAgentDefaults, serverSnapshot);
}

/** The default tool when it is one of `usable`; null for `automatic` or a tool not ready here. */
export function usableDefault(choice: string, usable: ReadonlyArray<{ id: string }>): string | null {
  if (choice === AUTOMATIC) return null;
  return usable.some((runtime) => runtime.id === choice) ? choice : null;
}

/**
 * The conversation tool a folder opens on: the folder's own last choice, then the app default,
 * each only when usable here; null leaves the caller's fallback, the first usable tool.
 */
export function preferredConversationRuntime(
  remembered: string | null,
  defaultRuntime: string,
  usable: ReadonlyArray<{ id: string }>,
): string | null {
  if (remembered !== null && usable.some((runtime) => runtime.id === remembered)) return remembered;
  return usableDefault(defaultRuntime, usable);
}

/** The model a new conversation asks for: the folder's kept model, then the default for this tool. */
export function preferredConversationModel(
  remembered: string | null,
  runtimeId: string,
  defaults: AgentDefaults["conversation"],
): string | null {
  if (remembered !== null) return remembered;
  if (defaults.runtime !== runtimeId || defaults.model === AUTOMATIC) return null;
  return defaults.model;
}
