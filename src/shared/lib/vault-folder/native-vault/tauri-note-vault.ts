import { Channel } from '@tauri-apps/api/core';

import type { NoteVaultPick, NoteVaultScan, NoteVaultScanProgress } from './note-vault-protocol';
import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The note-vault folder panel. Rust remembers the chosen folder and answers with a key the scan
 * sends back; the page never holds the vault's path. `null` when cancelled or outside the app.
 */
export async function pickTauriNoteVault(dialogTitle: string): Promise<NoteVaultPick | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<NoteVaultPick | null>('pick_note_vault', { dialogTitle });
}

/**
 * Walks the remembered vault under note rules and compares it with its copy folder, streaming the
 * running file count. Nothing is opened in the open folder and nothing is copied.
 */
export async function scanTauriNoteVault(
  rootPath: string,
  vaultKey: string,
  scanId: string,
  onProgress: (progress: NoteVaultScanProgress) => void,
): Promise<NoteVaultScan | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  const progress = new Channel<NoteVaultScanProgress>();
  progress.onmessage = onProgress;
  return invoke<NoteVaultScan>('scan_note_vault', { rootPath, vaultKey, scanId, progress });
}

/** Stops the named walk; it then rejects with `note-vault-scan-stopped`. */
export async function stopTauriNoteVaultScan(scanId: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  return invoke<boolean>('stop_note_vault_scan', { scanId });
}
