import type { SentLog } from '@/shared/contract/vault';
import { call } from '@/shared/lib/atlas-client/call';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

export const SENT_LOG_RELATIVE_PATH = '.ontology-atlas/llm-audit.jsonl';

export const NOTHING_SENT: SentLog = Object.freeze({ rows: [], total: 0, newer: 0, damaged: 0 });

export type SentLogFailure = 'changed' | 'expired' | 'failed';

/** The log as Rust tells it, or why it was not read: that is never "nothing sent". */
export async function readSentLog(handle: FileSystemDirectoryHandle): Promise<SentLog | SentLogFailure> {
  const vaultPath = getTauriVaultRootPath(handle);
  if (!vaultPath) return NOTHING_SENT;
  const reply = await call('vault_sent_log', { vaultPath });
  if (reply.kind === 'ok') return reply.value;
  switch (reply.failure.code) {
    case 'sent-log-changed':
      return 'changed';
    case 'deadline-passed':
      return 'expired';
    default:
      return 'failed';
  }
}
