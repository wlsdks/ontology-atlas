import { useCallback, useSyncExternalStore } from "react";
import { parseStoredJson, readStoredText, writeStoredJson, writeStoredText } from "./preference-storage/browser-storage";

/**
 * View mode, Developer or General (plain), kept per folder on this computer: one person reads
 * their own repository as a developer and a customer's folder in plain words. The open folder's
 * absolute path keys it, so a folder that moves starts afresh and its old entry waits for the old
 * path. Nothing in the folder changes, so a teammate's copy never inherits it.
 *
 * The unkeyed value (`AUDIENCE_PLAIN_KEY`) has two jobs: it is the value with no folder (or a
 * folder with no path, as in a browser), and the value a folder starts from until set there.
 */
const AUDIENCE_PLAIN_KEY = "demo:audience-plain:v1";
const AUDIENCE_BY_FOLDER_KEY = "ontology-atlas:audience-plain-by-folder:v1";
const AUDIENCE_EVENT = "ontology-atlas:audience-preference-change";

/** The developer view is the default; the plain view is the opt-in. */
export const DEFAULT_AUDIENCE_PLAIN = false;

type PlainByFolder = Readonly<Record<string, boolean>>;

const NONE: PlainByFolder = Object.freeze({});

/** The folder whose value reads and writes go to; `null` while none with a path is open. */
let boundFolder: string | null = null;

/** The value of a folder held only in memory (the read-only example); `null` while none is bound. */
let memoryPlain: boolean | null = null;

/** Parsed once per stored string, so every read of one value parses it once. */
let cached: { raw: string | null; byFolder: PlainByFolder } = { raw: null, byFolder: NONE };

function parseByFolder(raw: string | null): PlainByFolder {
  if (!raw) return NONE;
  const parsed = parseStoredJson(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NONE;
  const byFolder: Record<string, boolean> = {};
  for (const [root, plain] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof plain === "boolean") byFolder[root] = plain;
  }
  return byFolder;
}

function readByFolder(): PlainByFolder {
  const raw = readStoredText(AUDIENCE_BY_FOLDER_KEY);
  if (raw !== cached.raw) cached = { raw, byFolder: parseByFolder(raw) };
  return cached.byFolder;
}

function readUnboundPlain(): boolean {
  const saved = readStoredText(AUDIENCE_PLAIN_KEY);
  return saved === null ? DEFAULT_AUDIENCE_PLAIN : saved === "1";
}

function notify(): void {
  window.dispatchEvent(new Event(AUDIENCE_EVENT));
}

/**
 * Points reads and writes at the folder open at `rootPath`, or back at the single value with
 * `null`. The shell calls it as the open folder changes; subscribers redraw at once.
 */
export function bindAudienceFolder(rootPath: string | null): void {
  if (memoryPlain === null && rootPath === boundFolder) return;
  boundFolder = rootPath;
  memoryPlain = null;
  if (typeof window !== "undefined") notify();
}

/**
 * Points reads and writes at a value kept in memory only, starting at `plain`: the example is no
 * folder of the person's, so its view mode is never stored. Binding a folder ends it.
 */
export function bindAudienceMemory(plain: boolean): void {
  if (memoryPlain !== null) return;
  boundFolder = null;
  memoryPlain = plain;
  if (typeof window !== "undefined") notify();
}

export function readAudiencePlain(): boolean {
  if (typeof window === "undefined") return DEFAULT_AUDIENCE_PLAIN;
  if (memoryPlain !== null) return memoryPlain;
  if (boundFolder !== null) {
    const kept = readByFolder()[boundFolder];
    if (kept !== undefined) return kept;
  }
  return readUnboundPlain();
}

/** The value kept on this computer: the example's own, which starts plain and is never stored, is the default. */
export function readKeptAudiencePlain(): boolean {
  return memoryPlain === null ? readAudiencePlain() : DEFAULT_AUDIENCE_PLAIN;
}

export function writeAudiencePlain(next: boolean): void {
  if (typeof window === "undefined") return;
  if (memoryPlain !== null) {
    memoryPlain = next;
    notify();
    return;
  }
  if (boundFolder === null) writeStoredText(AUDIENCE_PLAIN_KEY, next ? "1" : "0");
  else writeStoredJson(AUDIENCE_BY_FOLDER_KEY, { ...readByFolder(), [boundFolder]: next });
  notify();
}

export function resetAudiencePlain(): void {
  writeAudiencePlain(DEFAULT_AUDIENCE_PLAIN);
}

export function subscribeAudiencePlain(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(AUDIENCE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(AUDIENCE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getServerSnapshot(): boolean {
  return DEFAULT_AUDIENCE_PLAIN;
}

/** The open folder's view mode and its writer; Settings and the map's View menu share it. */
export function useAudiencePlain(): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(subscribeAudiencePlain, readAudiencePlain, getServerSnapshot);
  const set = useCallback((next: boolean) => writeAudiencePlain(next), []);
  return [value, set];
}
