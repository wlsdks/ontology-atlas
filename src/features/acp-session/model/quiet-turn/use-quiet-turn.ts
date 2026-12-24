import { useCallback, useEffect, useRef, useState } from 'react';

import { readAcpTrouble, type AcpTrouble } from '../trouble/acp-trouble';
import { quietTurnSaving, type QuietTurnSaving } from './quiet-session';
import { runQuietTurn, type QuietTurnEnd } from './run-quiet-turn';

/**
 * The program's latest lines, not its first as the chat keeps: Claude's adapter writes a dozen
 * routine ones at every start, and what explains a failure comes after them.
 */
const DIAGNOSTICS_KEPT = 8;

export type QuietTurnStatus = 'idle' | 'starting' | 'answering' | QuietTurnEnd['outcome'];

export interface QuietTurn {
  status: QuietTurnStatus;
  /** Megabytes of the program's first download while it runs, else null. */
  downloadedMb: number | null;
  /** Why it failed: `detail` is the program's own error, `diagnostics` the lines it wrote beside it. */
  trouble: (AcpTrouble & { diagnostics: readonly string[] }) | null;
  /** What the chosen program is known to keep; null with no program. */
  saving: QuietTurnSaving | null;
  /** Sends one prompt; `onLine` gets each whole line of its answer. False when a turn runs or nothing can take it. */
  ask: (prompt: string, onLine: (line: string) => void) => boolean;
  /** Ends the running turn. The lines already handed over stand; no more come. */
  stop: () => void;
}

/**
 * One answer from the person's agent program without the chat, for the page that holds this hook.
 * Leaving the page, or choosing another folder or program, stops the turn.
 */
export function useQuietTurn({ runtimeId, folder }: { runtimeId: string | null; folder: string | null }): QuietTurn {
  const [status, setStatus] = useState<QuietTurnStatus>('idle');
  const [downloadedMb, setDownloadedMb] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<readonly string[]>([]);
  const runningRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    if (!runningRef.current) return;
    runningRef.current.abort();
    runningRef.current = null;
    setDownloadedMb(null);
    setStatus('stopped');
  }, []);

  const ask = useCallback((prompt: string, onLine: (line: string) => void) => {
    if (!runtimeId || !folder || runningRef.current) return false;
    const running = new AbortController();
    runningRef.current = running;
    /** A stopped turn says no more: the next one may already run. */
    const whileRunning = <A extends unknown[]>(report: (...args: A) => void) => (...args: A) => {
      if (runningRef.current === running) report(...args);
    };
    setDiagnostics([]);
    setError(null);
    setStatus('starting');
    void runQuietTurn({ runtimeId, folder, prompt }, {
      onDownload: whileRunning(setDownloadedMb),
      onAnswering: whileRunning(() => setStatus('answering')),
      onLine: whileRunning(onLine),
      onDiagnostic: whileRunning((line) => setDiagnostics((kept) => [...kept, line].slice(-DIAGNOSTICS_KEPT))),
      onEnd: whileRunning((end) => {
        runningRef.current = null;
        setDownloadedMb(null);
        if (end.outcome === 'failed') setError(end.error);
        setStatus(end.outcome);
      }),
    }, running.signal);
    return true;
  }, [folder, runtimeId]);

  useEffect(() => () => {
    stop();
    setError(null);
    setStatus('idle');
  }, [folder, runtimeId, stop]);

  return {
    status,
    downloadedMb,
    trouble: error === null ? null : { ...readAcpTrouble(error, diagnostics), diagnostics },
    saving: runtimeId ? quietTurnSaving(runtimeId) : null,
    ask,
    stop,
  };
}
