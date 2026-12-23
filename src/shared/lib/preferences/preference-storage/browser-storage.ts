/**
 * The one door to the webview's `localStorage` and `sessionStorage`. What lives there is memory
 * the app can lose (a choice, a width, a tab list): a browser with site data blocked, a full
 * quota, or a hand-edited value all read as "never stored", the screen a fresh install shows.
 * That is the answer, not a hidden failure, so it is decided here once and every caller reads
 * a typed absence (`null`, `undefined`) or a `false` write instead of wrapping its own try.
 */

export type StorageArea = "local" | "session";

function storageOf(area: StorageArea): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return area === "session" ? window.sessionStorage : window.localStorage;
  } catch {
    // Opaque origins throw on the property read itself.
    return null;
  }
}

/** The stored text, or `null` when nothing is stored or storage refuses to answer. */
export function readStoredText(key: string, area: StorageArea = "local"): string | null {
  return readStoredTextOr(key, null, area);
}

/**
 * The stored text, `null` when nothing is stored, or `whenRefused` when storage cannot be read at
 * all: for the rare memory where "blocked" must not read as "never stored" (a prompt that would
 * otherwise return on every launch).
 */
export function readStoredTextOr<Refused>(
  key: string,
  whenRefused: Refused,
  area: StorageArea = "local",
): string | null | Refused {
  const storage = storageOf(area);
  if (!storage) return whenRefused;
  try {
    return storage.getItem(key);
  } catch {
    return whenRefused;
  }
}

/** Every stored key; none when storage refuses to answer. */
export function storedTextKeys(area: StorageArea = "local"): string[] {
  try {
    return Object.keys(storageOf(area) ?? {});
  } catch {
    return [];
  }
}

/** Whether the value was kept; `false` when storage refused it (blocked, full). */
export function writeStoredText(key: string, value: string, area: StorageArea = "local"): boolean {
  const storage = storageOf(area);
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Whether the key is gone afterwards; `false` when storage refused the removal. */
export function removeStoredText(key: string, area: StorageArea = "local"): boolean {
  const storage = storageOf(area);
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * The JSON value of `raw`, or `undefined` when it is not JSON (a hand edit, a write cut short).
 * `undefined` is no JSON value, so it never collides with a stored `null`; the caller still
 * validates the shape.
 */
export function parseStoredJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** The parsed stored value, or `undefined` when nothing readable is stored. */
export function readStoredJson(key: string, area: StorageArea = "local"): unknown {
  const raw = readStoredText(key, area);
  return raw === null ? undefined : parseStoredJson(raw);
}

/** Stores `value` as JSON; `false` when storage refused it. */
export function writeStoredJson(key: string, value: unknown, area: StorageArea = "local"): boolean {
  return writeStoredText(key, JSON.stringify(value), area);
}
