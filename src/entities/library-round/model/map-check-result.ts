import type { MapCheckFinding, MapCheckRule } from '@/shared/lib/automations/tauri-map-check';

import { type SidecarFile, openAppRecordFile } from '@/shared/lib/vault-folder/sidecar-file';

/**
 * `.ontology-atlas/map-check-result.json`: the last finished map check, the one the next check's
 * "new" is measured from. It arrives with a folder like any other file, so it is read as untrusted
 * input: anything unexpected makes the whole file unreadable, and its text is only ever data.
 */

const MAP_CHECK_RESULT_FILE = 'map-check-result.json';
export const MAP_CHECK_RESULT_PATH = `.ontology-atlas/${MAP_CHECK_RESULT_FILE}`;
export const MAX_KEPT_FINDINGS = 5_000;
/** As many as the check names. */
const MAX_LEFT_OUT = 5_000;
/** Twice what Atlas writes; a longer file is not one of its own. */
const MAX_RESULT_CHARACTERS = 4_000_000;

const MAP_CHECK_RULES: readonly MapCheckRule[] = ['codeChanged', 'citedFileGone', 'namesGoneFile', 'descriptionBehind'];

export interface KeptMapCheckFinding extends MapCheckFinding {
  isNew: boolean;
}

export interface FinishedMapCheck {
  v: 1;
  /** The run's id, the one its ledger line carries. */
  id: string;
  endedAt: string;
  branch: string | null;
  /** The branch the check before this one ran on, when it was another one. */
  otherBranch: string | null;
  /** `compared + notDated`. */
  concepts: number;
  compared: number;
  notDated: number;
  /** Ids of concepts that were not compared; fewer than `notDated` when they are not all named. */
  leftOut: string[];
  /** Some folders were not read, so their concepts are in none of the counts. */
  partlyListed: boolean;
  hasCode: boolean;
  totalFindings: number;
  /** More was found than is kept, so nothing is marked new. */
  tooMany: boolean;
  /** No check had finished before this one, so nothing is marked new. */
  isFirst: boolean;
  /** False when which findings are new cannot be told, so nothing is marked new. */
  newKnown: boolean;
  findings: KeptMapCheckFinding[];
}

export type MapCheckReading = { status: 'none' } | { status: 'unreadable' } | { status: 'ok'; check: FinishedMapCheck };

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const isBranch = (value: unknown): value is string | null => value === null || typeof value === 'string';

function readFinding(value: unknown): KeptMapCheckFinding | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const rule = MAP_CHECK_RULES.find((known) => known === item.rule);
  if (!rule || typeof item.conceptId !== 'string' || item.conceptId === '' || typeof item.path !== 'string') return null;
  if (item.date !== null && !isTime(item.date)) return null;
  if (item.daysBehind !== null && typeof item.daysBehind !== 'number') return null;
  if (typeof item.isNew !== 'boolean') return null;
  return { conceptId: item.conceptId, rule, path: item.path, date: item.date, daysBehind: item.daysBehind, isNew: item.isNew };
}

/** `null` for anything but a list of ids. A file without the list names none of those it left out. */
function readLeftOut(value: unknown, notDated: number): string[] | null {
  if (!Array.isArray(value) || value.length > Math.min(MAX_LEFT_OUT, notDated)) return null;
  return value.every((id): id is string => typeof id === 'string' && id !== '') ? value : null;
}

function readFinished(value: unknown): FinishedMapCheck | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const { id, endedAt, branch, otherBranch, concepts, compared, notDated, partlyListed, hasCode, totalFindings, tooMany, newKnown, findings, v } = item;
  if (v !== 1 || typeof id !== 'string' || !isTime(endedAt) || !isBranch(branch) || !isBranch(otherBranch)) return null;
  if (!isCount(concepts) || !isCount(compared) || !isCount(notDated) || !isCount(totalFindings)) return null;
  if (typeof partlyListed !== 'boolean' || typeof hasCode !== 'boolean' || typeof tooMany !== 'boolean' || typeof newKnown !== 'boolean') return null;
  if (!Array.isArray(findings) || findings.length > MAX_KEPT_FINDINGS || findings.length > totalFindings) return null;
  if (!tooMany && findings.length !== totalFindings) return null;
  const leftOut = readLeftOut(item.leftOut ?? [], notDated);
  if (!leftOut) return null;
  const kept: KeptMapCheckFinding[] = [];
  for (const entry of findings) {
    const finding = readFinding(entry);
    if (!finding || (finding.isNew && (tooMany || !newKnown))) return null;
    kept.push(finding);
  }
  return { v: 1, id, endedAt, branch, otherBranch, concepts, compared, notDated, leftOut, partlyListed, hasCode, totalFindings, tooMany, isFirst: item.isFirst === true, newKnown, findings: kept };
}

/** An empty file is one whose first write was cut short, so no check has finished. */
export function parseFinishedMapCheck(text: string | null): MapCheckReading {
  if (text === null || text.trim() === '') return { status: 'none' };
  if (text.length > MAX_RESULT_CHARACTERS) return { status: 'unreadable' };
  try {
    const check = readFinished(JSON.parse(text));
    return check ? { status: 'ok', check } : { status: 'unreadable' };
  } catch {
    return { status: 'unreadable' };
  }
}

export interface FinishedMapCheckFile {
  /** Never throws: a file the system refuses reads as unreadable. */
  read(): Promise<MapCheckReading>;
  replace(check: FinishedMapCheck): Promise<void>;
}

export function createFinishedMapCheckFile(file: SidecarFile): FinishedMapCheckFile {
  return {
    read: () => file.read().then(parseFinishedMapCheck, () => ({ status: 'unreadable' })),
    replace: (check) => file.write(JSON.stringify(check) + '\n'),
  };
}

export function openFinishedMapCheckFile(handle: FileSystemDirectoryHandle): FinishedMapCheckFile {
  return createFinishedMapCheckFile(openAppRecordFile(handle, MAP_CHECK_RESULT_FILE));
}
