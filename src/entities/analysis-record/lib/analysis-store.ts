import type { Analyses } from '@/shared/contract/vault';
import { appendTauriAnalysisRecord, canAppendAnalysisRecords } from '@/shared/lib/desktop-shell/tauri-analysis-records';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { toldRecord } from '@/shared/lib/vault-folder/told-record';

import {
  analysisRecordFileName,
  serializeAnalysisRecord,
  type AnalysisRecord,
} from '../model/analysis-record.mts';

export type AnalysesRead = Analyses | { kind: 'unreadable' };

/** The newest answers of the folder, judged by Rust (`src-tauri/crates/analysis-archive-format`). */
export async function readAnalyses(handle: FileSystemDirectoryHandle): Promise<AnalysesRead> {
  const told = await toldRecord('vault_analyses', handle);
  return told.kind === 'gone' ? { kind: 'absent' } : told;
}

export function analysisArchiveWritable(handle: FileSystemDirectoryHandle | null, writable: boolean): boolean {
  return writable && !!handle && !!getTauriVaultRootPath(handle) && canAppendAnalysisRecords();
}

/** The handle is captured when the request starts; callers must never substitute a later vault. */
export async function appendAnalysisRecord(
  capturedHandle: FileSystemDirectoryHandle,
  record: AnalysisRecord,
  writable: boolean,
): Promise<{ fileName: string; created: boolean }> {
  if (!analysisArchiveWritable(capturedHandle, writable)) throw new Error('A writable ontology folder in the installed app is required.');
  const rootPath = getTauriVaultRootPath(capturedHandle)!;
  const result = await appendTauriAnalysisRecord(rootPath, analysisRecordFileName(record), serializeAnalysisRecord(record));
  window.dispatchEvent(new Event('atlas-analysis-records-changed'));
  return result;
}
