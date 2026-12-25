/** IndexedDB store for `LocalFsHandleRecord`: the app's remembered folders, each keyed by its absolute path. */

import { deadline } from '@/shared/lib/scheduling/delays';
import { idbDel, idbGet, idbSet } from '@/shared/lib/vault-folder/idb-kv';
import { tauriVaultPathExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { RecordedFolderContents } from '@/shared/lib/vault-folder/folder-contents';
import type { LocalFsHandleRecord } from '../model/local-fs-handle-record';

export const CURRENT_LOCAL_FS_HANDLE_ID = 'current';

const KEY_PREFIX = 'docs-vault:fs-handle:';
const RECENT_KEY = 'docs-vault:fs-handle:recent';
/** Folders remembered, those gone from their path not counted. The door's help says the number. */
const RECENT_FOLDERS_KEPT = 20;
/** An unresponsive volume holds the next write no longer than this; its folder then counts as there. */
const PROBE_DEADLINE_MS = 400;

function recordKey(id: string): string {
  return `${KEY_PREFIX}${id}`;
}

function normalizeStoredRecord(record: LocalFsHandleRecord): LocalFsHandleRecord {
  if (record.desktopRootPath) {
    return {
      ...record,
      handle: createTauriVaultHandle(record.desktopRootPath, record.name),
    };
  }
  return record;
}

/** Every record the app writes carries its folder's path (`toStoredRecord`), so the path is the identity. */
function recordIdentity(record: LocalFsHandleRecord): string {
  return record.desktopRootPath ?? record.id;
}

function toStoredRecord({ choice: _asked, ...record }: LocalFsHandleRecord): LocalFsHandleRecord {
  const desktopRootPath = getTauriVaultRootPath(record.handle) ?? record.desktopRootPath;
  if (desktopRootPath) {
    return {
      ...record,
      desktopRootPath,
      handle: { name: record.handle.name },
    } as unknown as LocalFsHandleRecord;
  }
  return record;
}

/** Record and recent-list writes share order without delaying rename or deeplink call sites. */
let handleWrites: Promise<unknown> = Promise.resolve();

function queueHandleWrite<T>(operation: () => Promise<T>): Promise<T> {
  // `then(op, op)` so a rejected predecessor does not cancel the next write.
  const run = handleWrites.then(operation, operation);
  // The chain itself must never hold a rejection, or every later write inherits it.
  handleWrites = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function rememberRecentLocalFsHandle(record: LocalFsHandleRecord): Promise<void> {
  const storedRecord = toStoredRecord(record);
  const identity = recordIdentity(storedRecord);
  const existing = (await idbGet<LocalFsHandleRecord[]>(RECENT_KEY)) ?? [];
  const next = [
    storedRecord,
    ...existing.filter((item) => recordIdentity(item) !== identity),
  ]
    .sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
  await idbSet(RECENT_KEY, await withinMemory(next));
}

/**
 * The twenty folders last open, and every folder gone from its path beside them: a missing one takes
 * no place, and only the person takes it off the list. Asks the disk only past twenty.
 */
async function withinMemory(records: LocalFsHandleRecord[]): Promise<LocalFsHandleRecord[]> {
  if (records.length <= RECENT_FOLDERS_KEPT) return records;
  const gone = await Promise.all(records.map(isGone));
  let kept = 0;
  return records.filter((_, at) => gone[at] || (kept += 1) <= RECENT_FOLDERS_KEPT);
}

function isGone(record: LocalFsHandleRecord): Promise<boolean> {
  const path = record.desktopRootPath;
  if (!path) return Promise.resolve(false);
  return new Promise((resolve) => {
    const cancel = deadline(() => resolve(false), PROBE_DEADLINE_MS);
    const answer = (gone: boolean) => {
      cancel();
      resolve(gone);
    };
    // A folder that is there but not yet granted again refuses with this code; any other refusal is a gone path.
    tauriVaultPathExists(path, 'directory').then(
      (exists) => answer(!exists),
      (error: unknown) => answer(!String(error instanceof Error ? error.message : error).includes('not-granted')),
    );
  });
}

export async function getLocalFsHandle(
  id: string = CURRENT_LOCAL_FS_HANDLE_ID,
): Promise<LocalFsHandleRecord | undefined> {
  const stored = await idbGet<LocalFsHandleRecord>(recordKey(id));
  return stored ? normalizeStoredRecord(stored) : undefined;
}

/** What one read of a folder found; written together, and kept together until the next read. */
const READ_CONTENTS = ['docCount', 'conceptCount', 'organizationDocumentCount', 'taughtJobCount', 'taughtJobNames', 'sourceCount', 'folderKind', 'mapSummary', 'countedAt'] as const;
type ReadContents = Pick<LocalFsHandleRecord, (typeof READ_CONTENTS)[number]>;

function readContentsOf(record: LocalFsHandleRecord): ReadContents | null {
  const kept: ReadContents = {};
  for (const field of READ_CONTENTS) {
    if (record[field] !== undefined) Object.assign(kept, { [field]: record[field] });
  }
  return Object.keys(kept).length > 0 ? kept : null;
}

/**
 * A folder written again without contents, as a pick does before its read, keeps what its last
 * read found until the new read replaces it: a read cut short would otherwise leave the listed
 * folder blank. Only a desktop record has an identity of its own (its path); on the web every
 * record is `current`, so nothing can be told to be the same folder.
 */
async function withKeptContents(record: LocalFsHandleRecord): Promise<LocalFsHandleRecord> {
  const identity = record.desktopRootPath;
  if (!identity || readContentsOf(record)) return record;
  const current = await idbGet<LocalFsHandleRecord>(recordKey(record.id));
  const recent = (await idbGet<LocalFsHandleRecord[]>(RECENT_KEY)) ?? [];
  for (const previous of [current, ...recent]) {
    if (!previous || recordIdentity(previous) !== identity) continue;
    const kept = readContentsOf(previous);
    if (kept) return { ...record, ...kept };
  }
  return record;
}

export async function putLocalFsHandle(record: LocalFsHandleRecord): Promise<void> {
  const storedRecord = toStoredRecord(record);
  return queueHandleWrite(async () => {
    const next = await withKeptContents(storedRecord);
    await idbSet(recordKey(record.id), next);
    await rememberRecentLocalFsHandle(next);
  });
}

export async function deleteLocalFsHandle(
  id: string = CURRENT_LOCAL_FS_HANDLE_ID,
): Promise<void> {
  return queueHandleWrite(() => idbDel(recordKey(id)));
}

/** Removes a folder from the list; its map picture leaves with it, from the current record too. */
export async function forgetRecentLocalFsHandle(
  record: LocalFsHandleRecord,
): Promise<void> {
  const identity = recordIdentity(toStoredRecord(record));
  // Queued too, or a racing load could resurrect the removed folder.
  return queueHandleWrite(async () => {
    const existing = (await idbGet<LocalFsHandleRecord[]>(RECENT_KEY)) ?? [];
    await idbSet(
      RECENT_KEY,
      existing.filter((item) => recordIdentity(item) !== identity),
    );
    const current = await idbGet<LocalFsHandleRecord>(recordKey(CURRENT_LOCAL_FS_HANDLE_ID));
    if (current?.mapSummary && recordIdentity(current) === identity) {
      const { mapSummary: _forgotten, ...kept } = current;
      await idbSet(recordKey(CURRENT_LOCAL_FS_HANDLE_ID), kept);
    }
  });
}

export async function touchLocalFsHandle(
  id: string = CURRENT_LOCAL_FS_HANDLE_ID,
): Promise<void> {
  return queueHandleWrite(async () => {
    const existing = await idbGet<LocalFsHandleRecord>(recordKey(id));
    if (!existing) return;
    const next = { ...existing, lastAccessedAt: Date.now() };
    await idbSet(recordKey(id), next);
    await rememberRecentLocalFsHandle(next);
  });
}

/** Writes folder contents to both the record and its recent entry, which different screens read; no-op without a record. */
export async function recordLocalFsHandleContents(
  contents: RecordedFolderContents,
  id: string = CURRENT_LOCAL_FS_HANDLE_ID,
): Promise<void> {
  return queueHandleWrite(async () => {
    const existing = await idbGet<LocalFsHandleRecord>(recordKey(id));
    if (!existing) return;
    const next: LocalFsHandleRecord = {
      ...existing,
      docCount: contents.docCount,
      conceptCount: contents.conceptCount,
      organizationDocumentCount: contents.organizationDocumentCount,
      taughtJobCount: contents.taughtJobCount,
      taughtJobNames: contents.taughtJobNames,
      sourceCount: contents.sourceCount,
      folderKind: contents.folderKind ?? undefined,
      mapSummary: contents.mapSummary,
      countedAt: Date.now(),
    };
    await idbSet(recordKey(id), next);
    await rememberRecentLocalFsHandle(next);
  });
}

/**
 * Writes what a read of a listed folder found onto its recent entry, and onto the `current` record
 * when that is the same folder, leaving the list's order alone: the read was the app's, not a visit.
 * No-op for a folder no longer listed, so a read that finishes after a removal cannot bring it back.
 */
export async function recordListedLocalFsHandleContents(
  record: LocalFsHandleRecord,
  contents: RecordedFolderContents,
): Promise<void> {
  // Web records all share the id `current`, so only a path names one listed folder.
  const identity = toStoredRecord(record).desktopRootPath;
  if (!identity) return;
  return queueHandleWrite(async () => {
    const existing = (await idbGet<LocalFsHandleRecord[]>(RECENT_KEY)) ?? [];
    if (!existing.some((item) => recordIdentity(item) === identity)) return;
    const found = {
      docCount: contents.docCount,
      conceptCount: contents.conceptCount,
      organizationDocumentCount: contents.organizationDocumentCount,
      taughtJobCount: contents.taughtJobCount,
      taughtJobNames: contents.taughtJobNames,
      sourceCount: contents.sourceCount,
      folderKind: contents.folderKind ?? undefined,
      mapSummary: contents.mapSummary,
      countedAt: Date.now(),
    };
    await idbSet(
      RECENT_KEY,
      existing.map((item) => (recordIdentity(item) === identity ? { ...item, ...found } : item)),
    );
    const current = await idbGet<LocalFsHandleRecord>(recordKey(CURRENT_LOCAL_FS_HANDLE_ID));
    if (current && recordIdentity(current) === identity) {
      await idbSet(recordKey(CURRENT_LOCAL_FS_HANDLE_ID), { ...current, ...found });
    }
  });
}

export async function listRecentLocalFsHandles(): Promise<LocalFsHandleRecord[]> {
  const records = (await idbGet<LocalFsHandleRecord[]>(RECENT_KEY)) ?? [];
  return records
    .map(normalizeStoredRecord)
    .sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
}
