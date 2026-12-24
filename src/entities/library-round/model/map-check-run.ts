import type { MapCheckRule } from '@/shared/lib/automations/tauri-map-check';

/** A map check's line in `rounds-ledger.jsonl`. An older build knows neither outcome and skips it. */

export type MapCheckEnd = 'checked' | 'nothingCompared' | 'noGit' | 'stopped' | 'overTime' | 'failedFolder' | 'failedGit' | 'failedRecord';

const ENDS: readonly MapCheckEnd[] = ['checked', 'nothingCompared', 'noGit', 'stopped', 'overTime', 'failedFolder', 'failedGit', 'failedRecord'];

export interface MapCheckCounts {
  concepts: number;
  compared: number;
  notDated: number;
  partlyListed: boolean;
  hasCode: boolean;
  totalFindings: number;
  newFindings: number;
  /** Distinct concepts with a finding, and with a new one; the first is `null` when `tooMany`. */
  foundConcepts: number | null;
  newConcepts: number;
  tooMany: boolean;
  isFirst: boolean;
  newKnown: boolean;
}

export interface MapCheckRun {
  v: 1;
  id: string;
  /** The schedule's id and name, under the keys every ledger line uses. */
  roundId: string;
  roundName: string;
  kind: 'mapCheck';
  trigger: 'clock' | 'manual' | 'catch-up';
  startedAt: string;
  endedAt: string;
  /** Only `checked` counts: any other end left the last finished check as it was. */
  outcome: 'checked' | 'notChecked';
  end: MapCheckEnd;
  /** Present exactly when `end` is `checked`. */
  counts: MapCheckCounts | null;
  branch: string | null;
  otherBranch: string | null;
  /** Git's own words for a failure, cut. */
  detail: string | null;
  wallMs: number;
  cpuMs: number;
}

/** Concept, rule and path: what makes a finding the same one in two checks. */
export type MapCheckIdentity = [conceptId: string, rule: MapCheckRule, path: string];

/** What is written: the run and a few of its new findings, which are not read back into memory. */
export interface MapCheckLedgerLine extends MapCheckRun {
  newest: MapCheckIdentity[];
}

const MAX_NAMED_FINDINGS = 50;
/** Under the 8 KB a line may take, its line break included. */
const MAX_LINE_BYTES = 8_000;
/** Characters of the texts a folder or Git supplies. JSON writes one in six bytes at worst. */
const MAX_TEXT = { name: 120, branch: 200, detail: 300 } as const;

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const cut = (text: string | null, length: number) => (text === null ? null : text.slice(0, length));

/** Names the first new findings that fit the line. O(findings named). */
export function mapCheckLedgerLine(run: MapCheckRun, newFindings: readonly MapCheckIdentity[]): MapCheckLedgerLine {
  const line: MapCheckLedgerLine = {
    ...run,
    roundName: run.roundName.slice(0, MAX_TEXT.name),
    branch: cut(run.branch, MAX_TEXT.branch),
    otherBranch: cut(run.otherBranch, MAX_TEXT.branch),
    detail: cut(run.detail, MAX_TEXT.detail),
    newest: [],
  };
  let bytes = bytesOf(line);
  for (const identity of newFindings.slice(0, MAX_NAMED_FINDINGS)) {
    bytes += bytesOf(identity) + 1;
    if (bytes > MAX_LINE_BYTES) break;
    line.newest.push(identity);
  }
  return line;
}

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

function readCounts(value: unknown): MapCheckCounts | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  return {
    concepts: count(item.concepts),
    compared: count(item.compared),
    notDated: count(item.notDated),
    partlyListed: item.partlyListed === true,
    hasCode: item.hasCode === true,
    totalFindings: count(item.totalFindings),
    newFindings: count(item.newFindings),
    foundConcepts: item.foundConcepts === null ? null : count(item.foundConcepts),
    newConcepts: count(item.newConcepts),
    tooMany: item.tooMany === true,
    isFirst: item.isFirst === true,
    newKnown: item.newKnown === true,
  };
}

export function parseMapCheckRun(line: string): MapCheckRun | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  if (record.v !== 1 || record.kind !== 'mapCheck') return null;
  if (typeof record.id !== 'string' || typeof record.roundId !== 'string' || typeof record.roundName !== 'string') return null;
  if (typeof record.startedAt !== 'string' || typeof record.endedAt !== 'string') return null;
  const end = ENDS.find((known) => known === record.end);
  if (!end) return null;
  const counts = end === 'checked' ? readCounts(record.counts) : null;
  if (end === 'checked' && !counts) return null;
  return {
    v: 1,
    id: record.id,
    roundId: record.roundId,
    roundName: record.roundName,
    kind: 'mapCheck',
    trigger: record.trigger === 'manual' || record.trigger === 'catch-up' ? record.trigger : 'clock',
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    outcome: end === 'checked' ? 'checked' : 'notChecked',
    end,
    counts,
    branch: textOrNull(record.branch),
    otherBranch: textOrNull(record.otherBranch),
    detail: textOrNull(record.detail),
    wallMs: count(record.wallMs),
    cpuMs: count(record.cpuMs),
  };
}
