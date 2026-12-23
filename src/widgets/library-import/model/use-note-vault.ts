import { useCallback, useEffect, useRef, useState } from 'react';

import type { NoteVaultPick, NoteVaultScan } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import {
  pickTauriNoteVault,
  scanTauriNoteVault,
  stopTauriNoteVaultScan,
} from '@/shared/lib/vault-folder/native-vault/tauri-note-vault';

import { initialNoteVaultTicks, withNoteVaultTicks, type NoteVaultChoice } from './note-vault-flow';

export type NoteVaultState =
  | { phase: 'idle' }
  | { phase: 'reading'; vault: NoteVaultPick; files: number }
  | ({ phase: 'scanned'; vault: NoteVaultPick; scan: NoteVaultScan } & NoteVaultChoice);

const IDLE: NoteVaultState = { phase: 'idle' };

/** The walk's rejection when it was stopped, which is no failure. */
export function isStopped(error: unknown): boolean {
  return String(error instanceof Error ? error.message : error).includes('note-vault-scan-stopped');
}
let nextScanNumber = 1;

/**
 * The folder panel, the walk and its answer. One walk at a time: a newer pick, a Back or a close
 * stops the running one, and an answer that arrives after that is dropped.
 */
export function useNoteVault({ rootPath, pickTitle }: { rootPath: string | null; pickTitle: string }) {
  const [state, setState] = useState<NoteVaultState>(IDLE);
  /** The last walk was refused for a reason other than a stop; the tiles say so until the next pick. */
  const [failed, setFailed] = useState(false);
  const running = useRef<string | null>(null);
  const picking = useRef(false);

  const stop = useCallback(() => {
    const scanId = running.current;
    running.current = null;
    // Nothing waits on the stop; a refused one reaches the app log, and the walk's answer is dropped anyway.
    if (scanId) void stopTauriNoteVaultScan(scanId);
  }, []);

  const scan = useCallback((vault: NoteVaultPick) => {
    stop();
    if (!rootPath) return;
    const scanId = `note-vault-scan-${Date.now()}-${nextScanNumber++}`;
    running.current = scanId;
    const live = () => running.current === scanId;
    setFailed(false);
    setState({ phase: 'reading', vault, files: 0 });
    void scanTauriNoteVault(rootPath, vault.vaultKey, scanId, ({ files }) => {
      if (live()) setState({ phase: 'reading', vault, files });
    }).then(
      (answer) => {
        if (!live()) return;
        running.current = null;
        setState(answer ? { phase: 'scanned', vault, scan: answer, ticked: initialNoteVaultTicks(answer), replaceUnrecorded: false } : IDLE);
      },
      // A stopped walk was left on purpose; any other refusal returns to the tiles, says so and copies nothing.
      (error: unknown) => {
        if (!live()) return;
        running.current = null;
        setFailed(!isStopped(error));
        setState(IDLE);
      },
    );
  }, [rootPath, stop]);

  /** Opens the folder panel; a cancel leaves the dialog where it was, and a refusal reaches the app log. */
  const pick = useCallback(async () => {
    if (picking.current) return;
    picking.current = true;
    setFailed(false);
    try {
      const vault = await pickTauriNoteVault(pickTitle);
      if (vault) scan(vault);
    } finally {
      picking.current = false;
    }
  }, [pickTitle, scan]);

  const reset = useCallback(() => {
    stop();
    setFailed(false);
    setState(IDLE);
  }, [stop]);

  const setTicked = useCallback((next: Set<string>) => {
    setState((current) => (current.phase === 'scanned' ? { ...current, ...withNoteVaultTicks(current.scan, current, next) } : current));
  }, []);

  const setReplaceUnrecorded = useCallback((replaceUnrecorded: boolean) => {
    setState((current) => (current.phase === 'scanned' ? { ...current, replaceUnrecorded } : current));
  }, []);

  useEffect(() => stop, [stop]);

  return { state, failed, pick, scan, reset, setTicked, setReplaceUnrecorded };
}
