import type { CompileTurnEnd, CompileTurnRequest } from '@/features/vault-agent/model/compile/compile-turn-protocol';

import { comparableCompileTurn, recordedCompileTurn, type CompileTurnName, type CompileTurnPlayerState } from './compile-turn-player';
import type { LibraryBridge } from './library-bridge';

/**
 * The app's local Compile turn on a Library bridge: each `compile_turn` replays the events and the end
 * the Rust turn gave for the same folder and request, and refuses a request that differs from the
 * recorded one. With `null` the turn stays open until Stop.
 */
export function playCompileTurn(bridge: LibraryBridge, name: CompileTurnName | null): CompileTurnPlayerState {
  const recording = name === null ? null : recordedCompileTurn(name);
  const state: CompileTurnPlayerState = { requests: [], cancelled: 0 };
  const stops = new Map<string, () => void>();
  const inner = bridge.invoke;
  let tickets = 0;
  bridge.invoke = (command, args = {}) => {
    if (command === 'llm_chat_prepare') return Promise.resolve(`compile-${++tickets}`);
    if (command === 'llm_chat_cancel') {
      state.cancelled += 1;
      stops.get(String(args.requestId))?.();
      return Promise.resolve(true);
    }
    if (command !== 'compile_turn') return inner(command, args);
    const turn = args.turn as CompileTurnRequest;
    state.requests.push(turn);
    const stopped = new Promise<CompileTurnEnd>((resolve) => stops.set(String(args.requestId), () => resolve({ kind: 'cancelled' })));
    if (!recording) return stopped;
    if (comparableCompileTurn(turn) !== comparableCompileTurn(recording.turn)) return Promise.reject(new Error(`Not the recorded turn: ${comparableCompileTurn(turn)}`));
    const send = bridge.channel(args.events);
    const played = (async () => {
      for (const event of recording.events) {
        send(event);
        await Promise.resolve();
      }
      return recording.end;
    })();
    return Promise.race([stopped, played]);
  };
  return state;
}
