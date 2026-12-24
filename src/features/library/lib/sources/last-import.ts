import type { ImportUndoReport } from "@/shared/lib/vault-folder/native-vault/import-undo-protocol";
import {
  undoTauriSourceImport,
  type TauriSourceImportResult,
} from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";

import { isNewCopy } from "./landed-copy";

/** The last import into a folder that brought in a new copy, which can still be taken back. */
export interface LastImport {
  id: string;
  /** The new copies it wrote, below the open folder. One it wrote over an earlier copy cannot come back. */
  paths: readonly string[];
}

/** One per open folder, outside React, so leaving the Library does not end the offer; the app keeps what the import wrote. */
const imports = new Map<string, LastImport>();
const listeners = new Set<() => void>();
let nextImportNumber = 1;

export function newImportId(): string {
  return `source-import-${Date.now()}-${nextImportNumber++}`;
}

function put(rootPath: string, last: LastImport | null) {
  if (last) imports.set(rootPath, last);
  else imports.delete(rootPath);
  for (const listener of listeners) listener();
}

/** An import without a new copy leaves the offer of the one before it, as the app does. */
export function rememberImport(rootPath: string, id: string, results: readonly TauriSourceImportResult[]): void {
  const paths = results.flatMap((row) => (isNewCopy(row.status) && row.relativePath !== null ? [row.relativePath] : []));
  if (paths.length > 0) put(rootPath, { id, paths });
}

export function subscribeLastImport(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readLastImport(rootPath: string | null): LastImport | null {
  return (rootPath !== null && imports.get(rootPath)) || null;
}

/**
 * Takes the import back, once: the offer goes as it is pressed and returns only when nothing was
 * tried. `null` when it was already taken or a later import took its place.
 */
export async function takeBackImport(rootPath: string, id: string): Promise<ImportUndoReport | null> {
  const last = imports.get(rootPath);
  if (last?.id !== id) return null;
  put(rootPath, null);
  try {
    return await undoTauriSourceImport(rootPath, id);
  } catch (error) {
    if (!imports.has(rootPath)) put(rootPath, last);
    throw error;
  }
}
