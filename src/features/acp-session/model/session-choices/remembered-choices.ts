import { readStoredJson, removeStoredText, writeStoredJson } from "@/shared/lib/preferences/preference-storage/browser-storage";
/**
 * The chat tool and model a person last chose, per absolute folder path on this Mac, the mode each of
 * the last conversations was seen in, which of them stand apart, and the models each tool last offered, so Settings can list them before a conversation opens. A convenience
 * only: an entry that no longer names an offered tool or model is ignored, never applied.
 */

const STORAGE_KEY = 'ontology-atlas:agent-choices';
const VERSION = 1;

type ToolEntry = readonly [string, string];
type ModelEntry = readonly [string, string, string];

export interface OfferedModel {
  id: string;
  name: string;
}

/** A tool's list is bounded so a misbehaving adapter cannot grow the stored value without end. */
const MAX_OFFERED_MODELS = 64;

/** Conversations whose mode is kept, the latest last. */
const MAX_SEEN_MODES = 200;
/** Conversations that stand apart, the latest last: one older than these is no folder's latest. */
const MAX_APART = 200;

interface Remembered {
  apart: Set<string>;
  modes: Map<string, string>;
  tools: Map<string, ToolEntry>;
  models: Map<string, ModelEntry>;
  offered: Map<string, readonly OfferedModel[]>;
}

const modelKey = (folder: string, toolId: string) => `${folder}\u0000${toolId}`;
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

function parse(value: unknown): Remembered {
  const remembered: Remembered = { apart: new Set(), modes: new Map(), tools: new Map(), models: new Map(), offered: new Map() };
  if (!value || typeof value !== 'object') return remembered;
  const record = value as { v?: unknown; apart?: unknown; modes?: unknown; tools?: unknown; models?: unknown; offered?: unknown };
  if (record.v !== VERSION) return remembered;
  for (const item of Array.isArray(record.tools) ? record.tools : []) {
    if (Array.isArray(item) && item.length === 2 && item.every(isText)) {
      remembered.tools.set(item[0], [item[0], item[1]]);
    }
  }
  for (const item of Array.isArray(record.apart) ? record.apart : []) if (isText(item)) remembered.apart.add(item);
  for (const item of Array.isArray(record.modes) ? record.modes : []) {
    if (Array.isArray(item) && item.length === 2 && item.every(isText)) remembered.modes.set(item[0], item[1]);
  }
  for (const item of Array.isArray(record.models) ? record.models : []) {
    if (Array.isArray(item) && item.length === 3 && item.every(isText)) {
      remembered.models.set(modelKey(item[0], item[1]), [item[0], item[1], item[2]]);
    }
  }
  for (const item of Array.isArray(record.offered) ? record.offered : []) {
    if (!Array.isArray(item) || item.length !== 2 || !isText(item[0]) || !Array.isArray(item[1])) continue;
    const models = (item[1] as unknown[])
      .filter((model): model is [string, string] => Array.isArray(model) && model.length === 2 && model.every(isText))
      .slice(0, MAX_OFFERED_MODELS)
      .map(([id, name]) => ({ id, name }));
    remembered.offered.set(item[0], models);
  }
  return remembered;
}

function read(): Remembered {
  return parse(readStoredJson(STORAGE_KEY));
}

function write(change: (remembered: Remembered) => void): void {
  if (typeof window === 'undefined') return;
  const remembered = read();
  change(remembered);
  writeStoredJson(STORAGE_KEY, {
    v: VERSION,
    apart: [...remembered.apart].slice(-MAX_APART),
    modes: [...remembered.modes].slice(-MAX_SEEN_MODES),
    tools: [...remembered.tools.values()],
    models: [...remembered.models.values()],
    offered: [...remembered.offered].map(([toolId, models]) => [toolId, models.map(({ id, name }) => [id, name])]),
  });
}

export function forgetRememberedChoices(): void {
  if (typeof window === 'undefined') return;
  removeStoredText(STORAGE_KEY);
}

export function rememberedTool(folder: string | null): string | null {
  return folder ? (read().tools.get(folder)?.[1] ?? null) : null;
}

export function rememberTool(folder: string | null, toolId: string): void {
  if (!folder || !toolId) return;
  write((remembered) => remembered.tools.set(folder, [folder, toolId]));
}

/** The mode a person last saw a conversation in: an agent may bring it back in another. */
export function lastSeenMode(sessionId: string): string | null {
  return read().modes.get(sessionId) ?? null;
}

export function rememberSeenMode(sessionId: string, modeId: string): void {
  if (!sessionId || !modeId || lastSeenMode(sessionId) === modeId) return;
  write((remembered) => {
    remembered.modes.delete(sessionId);
    remembered.modes.set(sessionId, modeId);
  });
}

/** Every conversation whose mode is kept with that mode, the latest last. */
export const seenModes = (): ReadonlyArray<[sessionId: string, modeId: string]> => [...read().modes];

/** The conversations about one matter of their own, the latest last. */
export const standingApart = (): string[] => [...read().apart];

/** Whether a conversation is about one matter of its own, so no other panel opens it as the folder's latest. */
export function doesStandApart(sessionId: string): boolean {
  return read().apart.has(sessionId);
}

export function rememberStandsApart(sessionId: string): void {
  if (sessionId) write((remembered) => remembered.apart.add(sessionId));
}

export function rememberedModel(folder: string | null, toolId: string): string | null {
  return folder ? (read().models.get(modelKey(folder, toolId))?.[2] ?? null) : null;
}

export function rememberModel(folder: string | null, toolId: string, modelId: string): void {
  if (!folder || !toolId || !modelId) return;
  write((remembered) => remembered.models.set(modelKey(folder, toolId), [folder, toolId, modelId]));
}

export function offeredModels(toolId: string): readonly OfferedModel[] {
  return read().offered.get(toolId) ?? [];
}

/** Writes only when the list differs, since every conversation start reports it. */
export function rememberOfferedModels(toolId: string, models: ReadonlyArray<{ id: string; name: string }>): void {
  if (!toolId) return;
  const next = models
    .filter((model) => isText(model.id))
    .slice(0, MAX_OFFERED_MODELS)
    .map(({ id, name }) => ({ id, name: isText(name) ? name : id }));
  const current = offeredModels(toolId);
  if (current.length === next.length && current.every((model, i) => model.id === next[i]?.id && model.name === next[i]?.name)) {
    return;
  }
  write((remembered) => {
    if (next.length === 0) remembered.offered.delete(toolId);
    else remembered.offered.set(toolId, next);
  });
}
