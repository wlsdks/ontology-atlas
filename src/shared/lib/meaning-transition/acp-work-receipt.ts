import { openToChange } from '../vault-folder/checked-save';
import { openVaultSidecar } from '../vault-folder/vault-sidecar';

/**
 * A bounded, local receipt for one write decision in the in-app ACP workbench, a person's or the
 * write rules': request, reviewed shape, allow/reject, result. It excludes chat transcripts, thoughts, tool output and absolute paths;
 * execution facts stay in activity.jsonl. Rust reads it back (`src-tauri/crates/vault-records/src/agent_work.rs`).
 */
export const ACP_WORK_RECEIPT_FILE = 'acp-work.jsonl';
const MAX_SNAPSHOTS = 200;

export type AcpWorkDecision = 'allowed' | 'rejected';
export type AcpWorkResult = 'pending' | 'completed' | 'failed' | 'cancelled' | 'not-run';
interface AcpWorkReceiptOrigin {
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
  origin?: AcpWorkReceiptOrigin;
  writerCorrelation?: AcpWriterCorrelation;
  /**
   * Present when the write applied without a card; absent means a person pressed. It names no
   * approver, because nobody acted.
   */
  appliedWithoutReview?: true;
}

const FORMAT = { v: 1 } as const;
/** How a line of this build begins. */
const OWN_LINE = '{"v":1,';

/** The lines a rewrite keeps: the newest of this build's, and every other one, which may be a newer Atlas's. */
function keptLines(raw: string): string[] {
  const lines = raw.split('\n').filter((line) => line.trim()).map((line) => ({ line, isOwn: line.startsWith(OWN_LINE) }));
  let over = lines.filter(({ isOwn }) => isOwn).length - (MAX_SNAPSHOTS - 1);
  return lines.filter(({ isOwn }) => !isOwn || over-- <= 0).map(({ line }) => line);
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
        const next = [...keptLines(file.text ?? ''), JSON.stringify({ ...FORMAT, ...receipt })].join('\n') + '\n';
        await file.write(next);
      });
    },
  };
}
