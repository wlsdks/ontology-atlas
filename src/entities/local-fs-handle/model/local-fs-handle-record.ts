import type { VaultMapSummary } from '@/shared/lib/open-vault/tree-facts-protocol';

/** A persisted directory handle with metadata; on Tauri a shim is rebuilt from `desktopRootPath`. */

export interface LocalFsHandleRecord {
  /** 'current' in single-vault mode. */
  id: string;
  /** Permission is separate; check it after restoring. */
  handle: FileSystemDirectoryHandle;
  /** Tauri stores the path because the handle cannot be structured-cloned there. */
  desktopRootPath?: string;
  name: string;
  createdAt: number;
  /** Refreshed on restore and open. */
  lastAccessedAt: number;
  /**
   * Counts from the last real read, cached at load because a chooser cannot read folders without a
   * permission gesture. Absent for older records, never shown as zero.
   */
  docCount?: number;
  /** The map's census (`MAP_CONCEPT_KINDS`). */
  conceptCount?: number;
  /** An organization folder's own things, from the same read: its documents, the jobs taught to the AI, and the files under `sources/`. */
  organizationDocumentCount?: number;
  taughtJobCount?: number;
  /** The jobs by name, at most twelve; absent on a record from before names were kept. */
  taughtJobNames?: string[];
  sourceCount?: number;
  /** `code` or `fde` from the same read; absent for an empty folder or an older record. */
  folderKind?: 'code' | 'fde';
  countedAt?: number;
  /**
   * The folder's last map as a small picture for the door's stage, written with the counts from
   * the same read and recomputable from the files alone; absent for older records.
   */
  mapSummary?: VaultMapSummary;
  /** The picked folder this row stands for, where the record is a project chosen in one. Asked for each list, never stored. */
  choice?: FolderOfProjects;
}

interface FolderOfProjects {
  folder: string;
  name: string;
  /** How many open with it; a row of one is called by that project. */
  count: number;
  /** Other picked folders whose choice has none but projects of this row, and goes with it. */
  alsoIn: readonly string[];
  /** The records of its projects, the one opened last first. */
  records: readonly LocalFsHandleRecord[];
}
