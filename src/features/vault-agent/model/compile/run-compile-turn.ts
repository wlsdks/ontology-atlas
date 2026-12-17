import { Channel } from '@tauri-apps/api/core';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

import type { CompileTurnArgs, CompileTurnEnd, CompileTurnRequest } from './compile-turn-protocol';

/**
 * One local Compile turn, run by the app (`src-tauri/src/llm/agent_turn/compile/`): Rust composes and
 * sends every request, writes its audit line and reads the folder. The events are progress only; the
 * answer is how the turn ended, and it alone carries proposals.
 */

/** Null in a browser, which has no app. Rejects with the app's code when no turn could start. */
export async function runCompileTurn(args: {
  turn: CompileTurnRequest;
  signal: AbortSignal;
  onEvent: (event: AgentTurnEvent) => void;
}): Promise<CompileTurnEnd | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const { signal, turn } = args;
  signal.throwIfAborted();
  const requestId = await invoke<string>('llm_chat_prepare');
  const cancel = () => void invoke('llm_chat_cancel', { requestId }).catch(() => undefined);
  if (signal.aborted) {
    cancel();
    signal.throwIfAborted();
  }
  signal.addEventListener('abort', cancel, { once: true });
  const events = new Channel<AgentTurnEvent>((event) => {
    if (!signal.aborted) args.onEvent(event);
  });
  try {
    const started: CompileTurnArgs & { events: Channel<AgentTurnEvent> } = { requestId, turn, events };
    return await invoke<CompileTurnEnd>('compile_turn', started);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
