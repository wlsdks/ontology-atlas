import { Channel } from '@tauri-apps/api/core';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { AgentTurnArgs, AgentTurnEvent, AgentTurnGateArgs, AgentTurnRequest } from './agent-turn-protocol';
import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * One API-key agent turn, run by the app (`src-tauri/crates/vault-agent/src/llm/agent_turn/`): Rust composes and sends
 * every request, writes its audit line, judges and runs the tools; the WebView hears its events and
 * says, before each write, whether the person wants to be asked. Stop cancels the turn's ticket (`llm_chat_prepare`), the registry
 * the app already ends on window close and quit. A browser has no app, so a turn answers null there.
 */

/**
 * Turns of a vault still ending after a Stop. The next turn waits for them: the app runs one turn
 * per conversation, and one audit file takes one reservation at a time.
 */
const endingTurns = new Map<string, Set<Promise<void>>>();

/**
 * After the app answers, how long its last event may still be on its way: events and the answer
 * travel apart. A turn whose end never arrives ends as failed rather than running forever.
 */
const LAST_EVENT_GRACE_MS = 2_000;

function rejectAborted(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason ?? new DOMException('The turn was stopped.', 'AbortError');
}

function endsTurn(event: AgentTurnEvent): boolean {
  return event.kind === 'done' || event.kind === 'cancelled' || event.kind === 'error';
}

/**
 * Runs the turn and hands its events to `onEvent` one at a time, in order. Resolves once the last event has been handled; rejects with the app's code when it refused
 * the turn before its first event, and with an `AbortError` when Stop came before the turn began.
 */
export async function runAgentTurn(args: {
  turn: AgentTurnRequest;
  signal: AbortSignal;
  onEvent: (event: AgentTurnEvent) => void;
  /** Whether Ask before every write is on; read each time a write would go without a card. */
  asksEveryWrite: () => boolean;
}): Promise<'ended' | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const { signal, turn } = args;
  rejectAborted(signal);
  while (endingTurns.has(turn.vaultPath)) {
    await Promise.all(endingTurns.get(turn.vaultPath) ?? []);
    rejectAborted(signal);
  }

  let requestId: string | null = null;
  let cancellation: Promise<unknown> | null = null;
  const cancel = () => {
    if (requestId && !cancellation) cancellation = invoke('llm_chat_cancel', { requestId }).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
  };
  let settle!: () => void;
  const settled = new Promise<void>((resolve) => { settle = resolve; });
  const onAbort = () => {
    const ending = endingTurns.get(turn.vaultPath) ?? new Set<Promise<void>>();
    ending.add(settled);
    endingTurns.set(turn.vaultPath, ending);
    cancel();
  };
  signal.addEventListener('abort', onAbort, { once: true });

  let lastSeq = 0;
  let ended = false;
  let markEnded!: () => void;
  const endArrived = new Promise<void>((resolve) => { markEnded = resolve; });
  let queue = Promise.resolve();
  // A page that cannot say asks: a card more, never a write nobody allowed.
  const asksEveryWrite = () => {
    try {
      return signal.aborted || args.asksEveryWrite();
    } catch (error) {
      reportWebviewError('unhandledrejection', error);
      return true;
    }
  };
  const handle = async (event: AgentTurnEvent) => {
    try {
      args.onEvent(event);
    } catch (error) {
      console.error('[agent-turn] an event handler failed', error);
    }
    if (event.kind !== 'settingAsked' || !requestId) return;
    const answer: AgentTurnGateArgs = { requestId, question: event.question, asksEveryWrite: asksEveryWrite() };
    await invoke('agent_turn_gate', answer).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
  };
  const events = new Channel<AgentTurnEvent>((event) => {
    // A repeated event, or one after the end, belongs to no turn the panel shows.
    if (ended || event.seq <= lastSeq) return;
    lastSeq = event.seq;
    if (endsTurn(event)) { ended = true; markEnded(); }
    queue = queue.then(() => handle(event));
  });

  try {
    requestId = await invoke<string>('llm_chat_prepare');
    if (signal.aborted) {
      cancel();
      rejectAborted(signal);
    }
    const started: AgentTurnArgs & { events: Channel<AgentTurnEvent> } = { requestId, turn, events };
    await invoke('agent_turn', started);
    let timer: CancelDelay | undefined;
    await Promise.race([endArrived, new Promise<void>((resolve) => { timer = deadline(resolve, LAST_EVENT_GRACE_MS); })]);
    timer?.();
    await queue;
    if (!ended) throw new Error('agent-turn-unfinished');
    return 'ended';
  } finally {
    signal.removeEventListener('abort', onAbort);
    await cancellation;
    const ending = endingTurns.get(turn.vaultPath);
    ending?.delete(settled);
    if (ending?.size === 0) endingTurns.delete(turn.vaultPath);
    settle();
  }
}
