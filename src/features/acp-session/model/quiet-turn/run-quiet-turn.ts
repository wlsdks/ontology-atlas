import {
  listenToAcpSession,
  prepareAcpAdapter,
  sendAcpLine,
  startAcpSession,
  stopAcpSession,
} from '@/shared/lib/agent-chat/tauri-acp';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { readAgentDefaults, preferredConversationModel } from '@/shared/lib/preferences/agent-default-preferences';

import { createAcpClient, type AcpClient } from '../acp-client';
import { textValue } from '../adapter-json';
import { readAdapterNotice } from '../connection/adapter-notice';
import { keptModelToApply } from '../connection/open-session';
import { GATED_SESSION_MODE } from '../runtime-wiring/runtime-gate';
import { rememberedModel } from '../session-choices/remembered-choices';
import { AGENT_EXITED, isDiagnosticStderr } from '../trouble/acp-trouble';
import { quietSessionMeta, quietTurnSaving } from './quiet-session';
import { wholeLines } from './whole-lines';

export interface QuietTurnRequest {
  runtimeId: string;
  /** Absolute path of the open folder. */
  folder: string;
  prompt: string;
}

export interface QuietTurnReports {
  /** The program's first start downloads it: megabytes so far, null before the first figure or once done. */
  onDownload: (megabytes: number | null) => void;
  /** The program holds the prompt. */
  onAnswering: () => void;
  onLine: (line: string) => void;
  /** The program's own lines, for a details view. */
  onDiagnostic: (line: string) => void;
  /** Once, before the program is ended: a person need not wait for that. */
  onEnd: (end: QuietTurnEnd) => void;
}

export type QuietTurnEnd =
  | { outcome: 'finished' }
  | { outcome: 'stopped' }
  | { outcome: 'failed'; error: string };

const BYTES_PER_MB = 1024 * 1024;

/**
 * One prompt to a program started for it alone, in a new session, never the chat's: each `acp_start`
 * is its own process. Every permission request is refused. Aborting `signal` stops it at any step.
 * Resolves once the program is ended, however the turn went; it never rejects.
 */
export async function runQuietTurn(
  { runtimeId, folder, prompt }: QuietTurnRequest,
  reports: QuietTurnReports,
  signal: AbortSignal,
): Promise<void> {
  let cutShort: (why: Error) => void = () => undefined;
  const cut = new Promise<never>((_, reject) => {
    cutShort = reject;
  });
  // eslint-disable-next-line no-restricted-syntax -- every step waits on `cut` itself; this only covers a cut that comes between two steps
  cut.catch(() => undefined);
  const onAbort = () => cutShort(new Error('quiet-turn-stopped'));
  signal.addEventListener('abort', onAbort, { once: true });
  if (signal.aborted) onAbort();
  /** Waits for `step` unless the turn is stopped or the program exits first. */
  const orCut = <T>(step: Promise<T>): Promise<T> => Promise.race([cut, step]);

  let acpSessionId: string | null = null;
  let detach: (() => void) | null = null;
  let client: AcpClient | null = null;
  let sessionId: string | null = null;
  try {
    await orCut(prepareAcpAdapter(runtimeId, (bytes) => {
      if (!signal.aborted) reports.onDownload(bytes === null ? null : Math.floor(bytes / BYTES_PER_MB));
    }));
    signal.throwIfAborted();
    // Waited for even when stopped: a program that starts after the stop must still be ended.
    const startedId = await startAcpSession(runtimeId, folder);
    if (!startedId) throw new Error('bridge-unavailable');
    acpSessionId = startedId;
    signal.throwIfAborted();

    let receive: ((line: string) => void) | null = null;
    const lines = wholeLines(reports.onLine);
    const opened = createAcpClient({
      send: (line) => sendAcpLine(startedId, line),
      subscribe: (onLine) => {
        receive = onLine;
        return () => {
          receive = null;
        };
      },
    }, {
      onUpdate: (update, context) => {
        if (signal.aborted || sessionId === null || context.sessionId !== sessionId) return;
        if (update.sessionUpdate !== 'agent_message_chunk') return;
        const text = (update.content as { text?: unknown } | undefined)?.text;
        if (typeof text === 'string') lines.add(text, textValue(update.messageId));
      },
      verdict: async () => 'ask',
      askUser: async () => null,
      cancelRequested: () => signal.aborted,
      onProtocolNotice: reports.onDiagnostic,
    });
    client = opened;
    detach = await listenToAcpSession(startedId, {
      onMessage: (line) => receive?.(line),
      onNotice: (message) => {
        const notice = readAdapterNotice(message);
        if (notice.kind === 'download-progress') {
          // A download in flight is not a hang; a real stall still times out.
          opened.extendPendingDeadlines();
          reports.onDownload(notice.megabytes);
        } else if (notice.kind === 'download-done') reports.onDownload(null);
        else reports.onDiagnostic(message);
      },
      onStderr: (line) => {
        if (isDiagnosticStderr(line)) reports.onDiagnostic(line);
      },
      onExit: () => cutShort(new Error(AGENT_EXITED)),
    });

    await orCut(opened.initialize());
    const session = await orCut(opened.newSession({ cwd: folder, mcpServers: [], meta: quietSessionMeta(runtimeId) }));
    sessionId = session.sessionId;
    const model = keptModelToApply(
      session.choices,
      preferredConversationModel(rememberedModel(folder, runtimeId), runtimeId, readAgentDefaults().conversation),
    );
    if (model !== null) await orCut(opened.setModel(sessionId, model));
    const mode = GATED_SESSION_MODE[runtimeId];
    if (mode && !await orCut(opened.setMode(sessionId, mode))) throw new Error(`gate-mode-failed:${mode}`);

    const answer = opened.prompt(sessionId, [{ type: 'text', text: prompt }]);
    reports.onAnswering();
    const { stopReason } = await orCut(answer);
    // Any other reason cut the answer short: its last line may be half of one.
    if (stopReason !== 'end_turn') throw new Error(`answer-cut-short:${stopReason ?? 'no-reason'}`);
    lines.end();
    reports.onEnd({ outcome: 'finished' });
  } catch (error) {
    reports.onEnd(signal.aborted
      ? { outcome: 'stopped' }
      : { outcome: 'failed', error: error instanceof Error ? error.message : String(error) });
  } finally {
    signal.removeEventListener('abort', onAbort);
    // A program that may have saved the conversation is asked to drop it, or the chat would list it.
    if (client && sessionId !== null && quietTurnSaving(runtimeId) === 'not-known') await client.deleteSession(sessionId);
    client?.dispose();
    detach?.();
    if (acpSessionId !== null) {
      await stopAcpSession(acpSessionId).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
    }
  }
}
