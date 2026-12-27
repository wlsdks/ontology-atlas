import { openToChange } from '../vault-folder/checked-save';
import { openVaultSidecar } from '../vault-folder/vault-sidecar';
import { textWithoutPaths } from './text-without-paths';

/**
 * A bounded, local receipt for one write decision in the in-app talk, a person's or the
 * write rules': request, reviewed shape, allow/reject, result. The line excludes chat transcripts,
 * thoughts, tool output and absolute paths; execution facts stay in activity.jsonl. Rust reads it
 * back (`src-tauri/crates/vault-records/src/agent_work.rs`).
 */
export const AGENT_WORK_RECEIPT_FILE = 'acp-work.jsonl';
const MAX_SNAPSHOTS = 200;

export type AgentWorkDecision = 'allowed' | 'rejected';
export type AgentWorkResult = 'pending' | 'completed' | 'failed' | 'cancelled' | 'not-run';
interface AgentWorkReceiptOrigin {
  /** The open folder's absolute path. Held in memory only: the line lies in the folder it would name. */
  vaultId: string;
  sessionGeneration: number;
  sessionId: string;
  userEventId: string;
  requestId: string | number;
  toolCallId: string;
}
interface TalkWriterCorrelation {
  status: 'verified';
  server: string;
  tool: string;
  toolCall: 'structured-mcp';
  approval: 'structured-mcp';
  terminal: 'not-observed' | 'pending' | 'completed' | 'failed' | 'cancelled';
}

interface AgentWorkReceiptItem {
  target: string | null;
  operation: string;
  relation: { from: string; type: string; to: string } | null;
  /** Field names only: values may contain long document bodies and do not belong here. */
  fields: string[];
}

export interface AgentWorkReceipt {
  v: 1;
  id: string;
  at: string;
  updatedAt: string;
  agent: string;
  /** The user's bounded request summary, never the agent's thought or full transcript. */
  request: string;
  tool: string;
  decision: AgentWorkDecision;
  result: AgentWorkResult;
  items: AgentWorkReceiptItem[];
  origin?: AgentWorkReceiptOrigin;
  writerCorrelation?: TalkWriterCorrelation;
  /**
   * Present when the write applied without a card; absent means a person pressed. It names no
   * approver, because nobody acted.
   */
  appliedWithoutReview?: true;
}

/** A receipt as its line holds it: of the folder the file lies in, so without that folder's path. */
type StoredAgentWorkReceipt = Omit<AgentWorkReceipt, 'origin'> & { origin?: Omit<AgentWorkReceiptOrigin, 'vaultId'> };

const FORMAT = { v: 1 } as const;
/** How a line of this build begins. */
const OWN_LINE = '{"v":1,';

/** The lines a rewrite keeps: the newest of this build's, and every other one, which may be a newer Atlas's. */
function keptLines(raw: string): string[] {
  const lines = raw.split('\n').filter((line) => line.trim()).map((line) => ({ line, isOwn: line.startsWith(OWN_LINE) }));
  let over = lines.filter(({ isOwn }) => isOwn).length - (MAX_SNAPSHOTS - 1);
  return lines.filter(({ isOwn }) => !isOwn || over-- <= 0).map(({ line }) => line);
}

/** The agent chose the names in `items`, so one may be a path; in memory they stay what the check compares. */
function toStored({ origin, ...receipt }: AgentWorkReceipt): StoredAgentWorkReceipt {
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
    ...(origin ? { origin: kept as StoredAgentWorkReceipt['origin'] } : {}),
  };
}

export interface AgentWorkReceiptStore {
  append(receipt: AgentWorkReceipt): Promise<void>;
}

export function createVaultAgentWorkReceiptStore(
  handle: FileSystemDirectoryHandle,
): AgentWorkReceiptStore {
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
        const file = await openToChange(directory, AGENT_WORK_RECEIPT_FILE);
        const next = [...keptLines(file.text ?? ''), JSON.stringify({ ...FORMAT, ...toStored(receipt) })].join('\n') + '\n';
        await file.write(next);
      });
    },
  };
}
