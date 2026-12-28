import { readStoredJson, removeStoredText, writeStoredJson } from "@/shared/lib/preferences/preference-storage/browser-storage";

/**
 * The chat tool, model and thinking length a person last chose, per absolute folder path on this Mac, and what they chose in
 * each conversation. A convenience only: an entry that names no tool or model offered now is ignored, never applied.
 */

const STORAGE_KEY = 'ontology-atlas:agent-choices';
const VERSION = 1;

type ToolEntry = readonly [string, string];
type ModelEntry = readonly [string, string, string];

/** What a conversation goes on with. `null`: what the person's own settings name. */
export interface ChosenInTalk {
  model: string | null;
  effort: string | null;
  /** Whether its program ran with `model`, which it keeps by itself then. */
  hasRun: boolean;
}
/** Of all folders. The one that was longest not chosen for goes first. */
const MOST_TALKS = 500;

interface Remembered {
  tools: Map<string, ToolEntry>;
  models: Map<string, ModelEntry>;
  efforts: Map<string, ModelEntry>;
  talks: Map<string, ChosenInTalk>;
}

const modelKey = (folder: string, toolId: string) => `${folder}\u0000${toolId}`;
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);

function parse(value: unknown): Remembered {
  const remembered: Remembered = { tools: new Map(), models: new Map(), efforts: new Map(), talks: new Map() };
  if (!value || typeof value !== 'object') return remembered;
  const record = value as { v?: unknown; tools?: unknown; models?: unknown; efforts?: unknown; talks?: unknown };
  if (record.v !== VERSION) return remembered;
  for (const item of Array.isArray(record.tools) ? record.tools : []) {
    if (Array.isArray(item) && item.length === 2 && item.every(isText)) {
      remembered.tools.set(item[0], [item[0], item[1]]);
    }
  }
  for (const kind of ['models', 'efforts'] as const) {
    const items = record[kind];
    for (const item of Array.isArray(items) ? items : []) {
      if (Array.isArray(item) && item.length === 3 && item.every(isText)) {
        remembered[kind].set(modelKey(item[0], item[1]), [item[0], item[1], item[2]]);
      }
    }
  }
  for (const item of Array.isArray(record.talks) ? record.talks : []) {
    if (!Array.isArray(item) || item.length !== 4) continue;
    const [id, model, effort, hasRun] = item as unknown[];
    if (isText(id) && isTextOrNull(model) && isTextOrNull(effort) && typeof hasRun === 'boolean') remembered.talks.set(id, { model, effort, hasRun });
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
    tools: [...remembered.tools.values()],
    models: [...remembered.models.values()],
    efforts: [...remembered.efforts.values()],
    talks: [...remembered.talks].slice(-MOST_TALKS).map(([id, { model, effort, hasRun }]) => [id, model, effort, hasRun]),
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

export function rememberedModel(folder: string | null, toolId: string): string | null {
  return folder ? (read().models.get(modelKey(folder, toolId))?.[2] ?? null) : null;
}

export function rememberModel(folder: string | null, toolId: string, modelId: string): void {
  if (!folder || !toolId || !modelId) return;
  write((remembered) => remembered.models.set(modelKey(folder, toolId), [folder, toolId, modelId]));
}

export function rememberedEffort(folder: string | null, toolId: string): string | null {
  return folder ? (read().efforts.get(modelKey(folder, toolId))?.[2] ?? null) : null;
}

/** `null` leaves it to the person's own settings again. */
export function rememberEffort(folder: string | null, toolId: string, effort: string | null): void {
  if (!folder || !toolId) return;
  const key = modelKey(folder, toolId);
  write(({ efforts }) => (effort === null ? efforts.delete(key) : efforts.set(key, [folder, toolId, effort])));
}

export const chosenInTalk = (id: string): ChosenInTalk | null => read().talks.get(id) ?? null;

export function keepChosenInTalk(id: string, chosen: ChosenInTalk): void {
  const isNothing = chosen.model === null && chosen.effort === null;
  if (isNothing && chosenInTalk(id) === null) return;
  write(({ talks }) => {
    talks.delete(id);
    if (!isNothing) talks.set(id, chosen);
  });
}
