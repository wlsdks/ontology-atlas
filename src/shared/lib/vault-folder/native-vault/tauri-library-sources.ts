import { Channel } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import type { NoteVaultPick } from './note-vault-protocol';
import type { DiscoverySkipReason, SourceDiscoveryReport } from './source-discovery-protocol';
import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The native "add documents" picker. Returns the absolute paths a person chose, or an
 * empty list when they cancelled; `null` outside the app, which has no picker.
 */
export async function pickTauriSourceFiles(dialogTitle?: string): Promise<string[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<string[]>('pick_source_files', dialogTitle ? { dialogTitle } : undefined);
}

export interface TauriSourceImportResult {
  pickedName: string;
  /** `replaced`: a note-vault copy whose bytes changed took the place of its earlier copy. */
  status: 'added' | 'duplicate' | 'renamed' | 'replaced' | 'failed';
  relativePath: string | null;
  sha256: string | null;
  size: number | null;
  reason: string | null;
}

/** Copies chosen files into `<vault>/sources/`, refusing bytes already there. */
export async function importTauriSourceFiles(
  rootPath: string,
  sourcePaths: readonly string[],
  importId: string,
): Promise<TauriSourceImportResult[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<TauriSourceImportResult[]>('import_source_files', { rootPath, sourcePaths: [...sourcePaths], importId });
}

export interface SourceImportUndoReport {
  removed: string[];
  /** `replaced`: the import wrote over an earlier copy, whose text is gone. */
  kept: { relativePath: string; reason: 'changed' | 'gone' | 'original-gone' | 'original-changed' | 'replaced' | 'unremovable' }[];
}

/** Removes the copies the folder's last import wrote, each only while it holds the bytes Atlas wrote. */
export async function undoTauriSourceImport(rootPath: string, importId: string): Promise<SourceImportUndoReport | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<SourceImportUndoReport>('undo_source_import', { rootPath, importId });
}

export interface SourceImportProgress {
  done: number;
  total: number;
}

/**
 * Copies paths Rust offered (picked, discovered or dropped) into `sources/`, each under the folders
 * Rust recorded for it, streaming progress. A path Rust never offered fails `source-not-offered`.
 */
export async function importTauriOfferedSources(
  rootPath: string,
  sourcePaths: readonly string[],
  importId: string,
  onProgress: (progress: SourceImportProgress) => void,
): Promise<TauriSourceImportResult[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  const progress = new Channel<SourceImportProgress>();
  progress.onmessage = onProgress;
  return invoke<TauriSourceImportResult[]>('import_offered_sources', {
    rootPath,
    sourcePaths: [...sourcePaths],
    importId,
    progress,
  });
}

/** Stops the named import after the file it is copying; what landed stays. */
export async function stopTauriSourceImport(importId: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  return invoke<boolean>('stop_source_import', { importId });
}

/** Creates `sources/` when missing and selects it in Finder, File Explorer or the file manager. */
export async function revealTauriSourcesFolder(rootPath: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  await invoke('reveal_sources_folder', { rootPath });
  return true;
}

export interface TauriDropOffer {
  /** Each `path` is the string to send back; `relativePath` is where it lands under `sources/`. */
  files: { path: string; relativePath: string; size: number }[];
  /** The first thousand skipped files; `skippedCounts` counts every one. */
  skipped: { relativePath: string; reason: DiscoverySkipReason }[];
  skippedCounts: Record<DiscoverySkipReason, number>;
  totalBytes: number;
  truncated: boolean;
  /** Dropped folders refused whole because they are, or hold, an open folder. */
  holdsOpenFolder: string[];
}

export type TauriSourceDropEvent =
  | { phase: 'over' }
  | { phase: 'leave' }
  | { phase: 'reading' }
  | { phase: 'offered'; offer: TauriDropOffer }
  /** One dropped folder holding note-vault settings: Rust remembers it and copies nothing yet. */
  | { phase: 'noteVault'; vault: NoteVaultPick };

/** Rust walks a native drop only while armed, so a drop on another screen reads nothing. */
export async function armTauriSourceDrop(armed: boolean): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('arm_source_drop', { armed });
}

/** Native window drops, offered by Rust; `null` outside the app, where the page's own drop events serve. */
export function subscribeTauriSourceDrop(
  listener: (event: TauriSourceDropEvent) => void,
): (() => void) | null {
  if (!getTauriInvoke()) return null;
  let stopped = false;
  let unlisten: (() => void) | null = null;
  void listen<TauriSourceDropEvent>('source-drop', (event) => {
    if (!stopped) listener(event.payload);
  }).then((stop) => {
    if (stopped) stop();
    else unlisten = stop;
  }, () => undefined);
  return () => {
    stopped = true;
    unlisten?.();
    unlisten = null;
  };
}

/**
 * Proposes documents of the open folder and of its projects' code folders that are not in the folder
 * yet. Nothing is copied; the person picks from the list first. `label` names the open folder.
 */
export async function discoverTauriSourceCandidates(vaultPath: string, label: string): Promise<SourceDiscoveryReport | null> {
  const invoke = getTauriInvoke();
  return invoke ? invoke<SourceDiscoveryReport>('discover_source_candidates', { vaultPath, label }) : null;
}
