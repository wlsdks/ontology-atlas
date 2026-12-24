import { useSyncExternalStore } from 'react';

import {
  MACHINE_APPROVALS_STORAGE_KEY,
  parseApprovals,
  serializeApprovals,
  type ApprovalEntry,
  type ApprovalSubject,
} from './machine-approvals-format';
import { readStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

/**
 * What this Mac allowed, per absolute folder path: connector and round definitions. A folder can arrive from a clone or a pull, so consent never travels with it.
 * A round's entry is its whole definition. A connector's is the SHA-256 of its line, since the line may
 * hold a secret somebody typed into the file.
 * It only restricts: missing or corrupt means not allowed, and the web, with no path, allows none.
 */

const CHANGE_EVENT = 'ontology-atlas:machine-approvals-change';

export interface MachineApprovals {
  allowed(subject: ApprovalSubject, folder: string | null, id: string): string | null;
  approves(subject: ApprovalSubject, folder: string | null, id: string, fingerprint: string): boolean;
}

/** A `Map`, so an id a folder file supplies, such as `__proto__`, stays a key. */
type Table = Map<string, ApprovalEntry>;

const keyOf = (subject: ApprovalSubject, folder: string, id: string) => `${subject}\u0000${folder}\u0000${id}`;

function tableOf(entries: readonly ApprovalEntry[]): Table {
  return new Map(entries.map((entry) => [keyOf(entry[0], entry[1], entry[2]), entry]));
}

function snapshotOf(table: Table): MachineApprovals {
  const allowed = (subject: ApprovalSubject, folder: string | null, id: string) =>
    folder ? (table.get(keyOf(subject, folder, id))?.[3] ?? null) : null;
  return {
    allowed,
    approves: (subject, folder, id, fingerprint) => allowed(subject, folder, id) === fingerprint,
  };
}

const NONE: MachineApprovals = snapshotOf(new Map());

/** A refused write keeps the press for this run; it wins until a write succeeds. */
let unsaved: Table | null = null;
let cache: {
  source: string | Table | null;
  table: Table;
  snapshot: MachineApprovals;
  list: readonly MachineApprovalItem[];
} | null = null;

function source(): string | Table | null {
  return unsaved ?? readStoredText(MACHINE_APPROVALS_STORAGE_KEY);
}

function current(): NonNullable<typeof cache> {
  const from = source();
  if (cache && cache.source === from) return cache;
  const table = typeof from === 'string' || from === null ? tableOf(parseApprovals(from)) : from;
  const list = [...table.values()].map(([subject, folder, id]) => ({ subject, folder, id }));
  cache = { source: from, table, snapshot: snapshotOf(table), list };
  return cache;
}

/** What was allowed, never the allowed definition itself. */
export interface MachineApprovalItem {
  subject: ApprovalSubject;
  folder: string;
  id: string;
}

const NO_ITEMS: readonly MachineApprovalItem[] = [];

export function listMachineApprovals(): readonly MachineApprovalItem[] {
  if (typeof window === 'undefined') return NO_ITEMS;
  return current().list;
}

/** Revoking only restricts. No folder forgets every folder; nothing inside a folder changes. */
export function forgetMachineApprovals({ folder }: { folder?: string } = {}): void {
  if (typeof window === 'undefined') return;
  const doomed = [...current().table.entries()].filter(([, entry]) => !folder || entry[1] === folder);
  if (doomed.length === 0) return;
  write((table) => {
    for (const [key] of doomed) table.delete(key);
  });
}

export function readMachineApprovals(): MachineApprovals {
  if (typeof window === 'undefined') return NONE;
  return current().snapshot;
}

function write(change: (table: Table) => void): boolean {
  if (typeof window === 'undefined') return false;
  const table: Table = new Map(current().table);
  change(table);
  // A refused write keeps the table in memory, so this session still honours the approval.
  unsaved = writeStoredText(MACHINE_APPROVALS_STORAGE_KEY, serializeApprovals([...table.values()])) ? null : table;
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

/** Only a press on this computer records one. False without a folder path. */
export function recordApproval(
  subject: ApprovalSubject,
  folder: string | null,
  id: string,
  fingerprint: string,
): boolean {
  if (!folder || !id) return false;
  return write((table) => {
    table.set(keyOf(subject, folder, id), [subject, folder, id, fingerprint]);
  });
}

export function forgetApproval(subject: ApprovalSubject, folder: string | null, id: string): void {
  if (!folder || !id) return;
  if (!current().table.has(keyOf(subject, folder, id))) return;
  write((table) => {
    table.delete(keyOf(subject, folder, id));
  });
}

export function subscribeMachineApprovals(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MACHINE_APPROVALS_STORAGE_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

async function digestOf(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Before 2026-12-24 a connector's entry held its line as text. Each becomes its digest, so what was allowed stays allowed. */
export async function forgetLineTexts(): Promise<void> {
  if (typeof window === 'undefined') return;
  const texts = [...current().table].filter(([, [subject, , , allowed]]) => subject === 'connector' && allowed.startsWith('{'));
  if (texts.length === 0) return;
  const digests = await Promise.all(texts.map(([, entry]) => digestOf(entry[3])));
  write((table) => {
    texts.forEach(([key, [subject, folder, id, text]], index) => {
      if (table.get(key)?.[3] === text) table.set(key, [subject, folder, id, digests[index]!]);
    });
  });
}

const serverSnapshot = () => NONE;

export function useMachineApprovals(): MachineApprovals {
  return useSyncExternalStore(subscribeMachineApprovals, readMachineApprovals, serverSnapshot);
}

const serverList = () => NO_ITEMS;

export function useMachineApprovalList(): readonly MachineApprovalItem[] {
  return useSyncExternalStore(subscribeMachineApprovals, listMachineApprovals, serverList);
}
