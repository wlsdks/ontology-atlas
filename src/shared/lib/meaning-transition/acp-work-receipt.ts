import { openToChange } from '../vault-folder/checked-save';
import { openVaultSidecar } from '../vault-folder/vault-sidecar';
import { textWithoutPaths } from './text-without-paths';

/**
 * A bounded, local receipt for one write decision in the in-app ACP workbench, a person's or the
 * write rules': request, reviewed shape, allow/reject, result. The line excludes chat transcripts,
 * thoughts, tool output and absolute paths; execution facts stay in activity.jsonl.
 */
export const ACP_WORK_RECEIPT_FILE = 'acp-work.jsonl';
const RECEIPT_FORMAT = 1;
const MAX_RECEIPTS = 50;
const MAX_SNAPSHOTS = 200;

export type AcpWorkDecision = 'allowed' | 'rejected';
export type AcpWorkResult = 'pending' | 'completed' | 'failed' | 'cancelled' | 'not-run';
interface AcpWorkReceiptOrigin {
  /** The open folder's absolute path. Held in memory only: the line lies in the folder it would name. */
  vaultId: string;
  sessionGeneration: number;
  sessionId: string;
  userEventId: string;
  requestId: string | number;
  toolCallId: string;
}
interface AcpWriterCorrelation {
  status: 'verified';
  server: string;
  tool: string;
  toolCall: 'structured-mcp';
  approval: 'structured-mcp';
  terminal: 'not-observed' | 'pending' | 'completed' | 'failed' | 'cancelled';
}

interface AcpWorkReceiptItem {
  target: string | null;
  operation: string;
  relation: { from: string; type: string; to: string } | null;
  /** Field names only: values may contain long document bodies and do not belong here. */
  fields: string[];
}

export interface AcpWorkReceipt {
  v: 1;
  id: string;
  at: string;
  updatedAt: string;
  agent: string;
  /** The user's bounded request summary, never the agent's thought or full transcript. */
  request: string;
  tool: string;
  decision: AcpWorkDecision;
  result: AcpWorkResult;
  items: AcpWorkReceiptItem[];
  /** Absent on legacy rows. Presence means every field must validate; malformed data is not legacy. */
  origin?: AcpWorkReceiptOrigin;
  writerCorrelation?: AcpWriterCorrelation;
  /**
   * Present when the write applied without a card; absent means a person pressed. It names no
   * approver, because nobody acted.
   */
  appliedWithoutReview?: true;
}

/**
 * A receipt as its line holds it: of the folder the file was read from, so without that folder's
 * path. The missing field keeps it out of the meaning-transition check, which compares the folder.
 */
export type StoredAcpWorkReceipt = Omit<AcpWorkReceipt, 'origin'> & { origin?: Omit<AcpWorkReceiptOrigin, 'vaultId'> };

/** Rows written before 2026-11-29 said `approvedBy: "auto-approve"` for the same fact. */
const LEGACY_APPROVED_BY = 'auto-approve';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readItem(value: unknown): AcpWorkReceiptItem | null {
  const row = record(value);
  if (!row || (typeof row.target !== 'string' && row.target !== null)) return null;
  if (typeof row.operation !== 'string' || !Array.isArray(row.fields)) return null;
  const fields = row.fields.filter((field): field is string => typeof field === 'string').slice(0, 32);
  const rawRelation = record(row.relation);
  const relation = rawRelation
    && typeof rawRelation.from === 'string'
    && typeof rawRelation.type === 'string'
    && typeof rawRelation.to === 'string'
      ? { from: rawRelation.from, type: rawRelation.type, to: rawRelation.to }
      : null;
  return {
    target: typeof row.target === 'string' ? row.target : null,
    operation: row.operation,
    relation,
    fields,
  };
}

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Rows written by an earlier version name the folder's path in `vaultId`. It is checked and not carried. */
function readOrigin(value: unknown): StoredAcpWorkReceipt['origin'] | null {
  const row = record(value);
  if (!row || (row.vaultId !== undefined && !nonblank(row.vaultId)) || !Number.isInteger(row.sessionGeneration) || Number(row.sessionGeneration) < 0
    || !nonblank(row.sessionId) || !nonblank(row.userEventId)
    || (typeof row.requestId !== 'string' && typeof row.requestId !== 'number')
    || !Number.isFinite(typeof row.requestId === 'number' ? row.requestId : 0)
    || !nonblank(row.toolCallId)) return null;
  return { sessionGeneration: row.sessionGeneration as number, sessionId: row.sessionId,
    userEventId: row.userEventId, requestId: row.requestId, toolCallId: row.toolCallId };
}

function readWriterCorrelation(value: unknown): AcpWriterCorrelation | null {
  const row = record(value);
  if (!row || row.status !== 'verified' || !nonblank(row.server) || !nonblank(row.tool)
    || row.toolCall !== 'structured-mcp' || row.approval !== 'structured-mcp'
    || !['not-observed', 'pending', 'completed', 'failed', 'cancelled'].includes(String(row.terminal))) return null;
  return { status: 'verified', server: row.server, tool: row.tool, toolCall: 'structured-mcp',
    approval: 'structured-mcp', terminal: row.terminal as AcpWriterCorrelation['terminal'] };
}

const DECISIONS = new Set<AcpWorkDecision>(['allowed', 'rejected']);
const RESULTS = new Set<AcpWorkResult>([
  'pending',
  'completed',
  'failed',
  'cancelled',
  'not-run',
]);

function readReceipt(value: unknown): StoredAcpWorkReceipt | null {
  const row = record(value);
  if (
    !row
    || row.v !== 1
    || typeof row.id !== 'string'
    || typeof row.at !== 'string'
    || typeof row.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(row.at))
    || !Number.isFinite(Date.parse(row.updatedAt))
    || typeof row.agent !== 'string'
    || typeof row.request !== 'string'
    || typeof row.tool !== 'string'
    || !DECISIONS.has(row.decision as AcpWorkDecision)
    || !RESULTS.has(row.result as AcpWorkResult)
    || !Array.isArray(row.items)
  ) {
    return null;
  }
  const items = row.items.slice(0, 50).map(readItem);
  if (items.some((item) => item === null)) return null;
  const origin = row.origin === undefined ? undefined : readOrigin(row.origin);
  const writerCorrelation = row.writerCorrelation === undefined ? undefined : readWriterCorrelation(row.writerCorrelation);
  if (origin === null || writerCorrelation === null) return null;
  if (row.approvedBy !== undefined && row.approvedBy !== LEGACY_APPROVED_BY) return null;
  const appliedWithoutReview = row.appliedWithoutReview === true || row.approvedBy === LEGACY_APPROVED_BY;
  if (row.appliedWithoutReview !== undefined && row.appliedWithoutReview !== true) return null;
  if (appliedWithoutReview && row.decision !== 'allowed') return null;
  if (row.decision === 'rejected' ? row.result !== 'not-run' : row.result === 'not-run') return null;
  if (writerCorrelation) {
    if (!origin) return null;
    const expectedTerminal = row.result === 'not-run' ? 'not-observed' : row.result;
    if (writerCorrelation.terminal !== expectedTerminal) return null;
  }
  return {
    v: 1,
    id: row.id,
    at: row.at,
    updatedAt: row.updatedAt,
    agent: row.agent,
    request: row.request,
    tool: row.tool,
    decision: row.decision as AcpWorkDecision,
    result: row.result as AcpWorkResult,
    items: items as AcpWorkReceiptItem[],
    ...(origin ? { origin } : {}),
    ...(writerCorrelation ? { writerCorrelation } : {}),
    ...(appliedWithoutReview ? { appliedWithoutReview: true as const } : {}),
  };
}

/**
 * JSONL contains append-only snapshots. The read model keeps the last valid
 * snapshot per decision id and returns oldest -> newest for activity surfaces.
 */
export function parseAcpWorkReceipts(
  raw: string,
  { limit = MAX_RECEIPTS }: { limit?: number } = {},
): StoredAcpWorkReceipt[] {
  const latest = new Map<string, StoredAcpWorkReceipt>();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const receipt = readReceipt(JSON.parse(line));
      if (receipt) {
        const originKey = receipt.origin
          ? JSON.stringify([receipt.origin.sessionGeneration, receipt.origin.sessionId,
              receipt.origin.userEventId, typeof receipt.origin.requestId, receipt.origin.requestId, receipt.origin.toolCallId])
          : 'legacy';
        latest.set(`${receipt.id}:${originKey}`, receipt);
      }
    } catch {
      // One interrupted append must not hide the rest of the local history.
    }
  }
  return [...latest.values()]
    .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
    .slice(-Math.max(0, limit));
}

/** Whether a newer Atlas wrote this line, in a format this build cannot read. */
function isNewerLine(line: string): boolean {
  try {
    const format = (JSON.parse(line) as { v?: unknown } | null)?.v;
    return typeof format === 'number' && Number.isInteger(format) && format > RECEIPT_FORMAT;
  } catch {
    return false;
  }
}

/** The agent work log as the screens read it. */
export interface AcpWork {
  receipts: StoredAcpWorkReceipt[];
  /** Lines a newer Atlas wrote, which no receipt stands for. */
  newerLines: number;
}

export const NO_ACP_WORK: AcpWork = Object.freeze({ receipts: [], newerLines: 0 });

export function readAcpWork(raw: string): AcpWork {
  return { receipts: parseAcpWorkReceipts(raw), newerLines: raw.split('\n').filter(isNewerLine).length };
}

/** The lines a rewrite keeps: the newest of this build's, and every one of a newer Atlas. */
function keptLines(raw: string): string[] {
  const lines = raw.split('\n').filter((line) => line.trim()).map((line) => ({ line, isNewer: isNewerLine(line) }));
  let over = lines.filter(({ isNewer }) => !isNewer).length - (MAX_SNAPSHOTS - 1);
  return lines.filter(({ isNewer }) => isNewer || over-- <= 0).map(({ line }) => line);
}

/** The agent chose the names in `items`, so one may be a path; in memory they stay what the check compares. */
function toStored({ origin, ...receipt }: AcpWorkReceipt): StoredAcpWorkReceipt {
  const { vaultId = null, ...kept } = origin ?? {};
  const named = (value: string) => textWithoutPaths(value, vaultId);
  return {
    ...receipt,
    items: receipt.items.map((item) => ({
      ...item,
      target: item.target === null ? null : named(item.target),
      relation: item.relation && { ...item.relation, from: named(item.relation.from), to: named(item.relation.to) },
      fields: item.fields.map(named),
    })),
    ...(origin ? { origin: kept as StoredAcpWorkReceipt['origin'] } : {}),
  };
}

export interface AcpWorkReceiptStore {
  append(receipt: AcpWorkReceipt): Promise<void>;
}

export function createVaultAcpWorkReceiptStore(
  handle: FileSystemDirectoryHandle,
): AcpWorkReceiptStore {
  let tail: Promise<void> = Promise.resolve();
  const enqueue = (operation: () => Promise<void>) => {
    const next = tail.then(operation, operation);
    tail = next;
    return next;
  };
  return {
    append(receipt) {
      return enqueue(async () => {
        const directory = await openVaultSidecar(handle, { create: true });
        const file = await openToChange(directory, ACP_WORK_RECEIPT_FILE);
        const next = [...keptLines(file.text ?? ''), JSON.stringify(toStored(receipt))].join('\n') + '\n';
        await file.write(next);
      });
    },
  };
}
