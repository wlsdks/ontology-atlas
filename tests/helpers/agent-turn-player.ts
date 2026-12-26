import type { Page } from '@playwright/test';

import type { AgentTurnEvent, AgentTurnRequest, ApplyHeldArgs } from '@/shared/lib/llm-connection/agent-turn-protocol';

/**
 * The app's API-key agent turn inside the faked app runtime of a browser spec: each `agent_turn`
 * replays a recorded event stream on its channel, asks the panel for its setting before every write
 * (`agent_turn_gate`), and keeps what the panel sent. A recording holds the runner's steps alone, so
 * what the app says of the turn's undo and of a write that waits is added here. Stop (`llm_chat_cancel`) ends the turn
 * as the app does: a recorded stop plays out its own ending, any other stream ends `cancelled`.
 * The runner's own rules are proven in `src-tauri/crates/vault-agent/src/llm/agent_turn/`.
 */

export interface AgentTurnPlayerState {
  requests: AgentTurnRequest[];
  /** The panel's answers, in order: whether Ask before every write is on. */
  asksEveryWrite: boolean[];
  applied: ApplyHeldArgs[];
  cancelled: number;
  /** True while the first turn waits before the held event. */
  holding: boolean;
  release(): void;
}

type PlayerWindow = Window & { __agentTurnPlayer: AgentTurnPlayerState };

export async function installAgentTurnPlayer(
  page: Page,
  options: {
    /** The events of each turn in order; a turn past the last replays the last. */
    streams: AgentTurnEvent[][];
    /** The first turn waits before the event with this `seq` until `release()` or Stop. */
    holdBeforeSeq?: number;
    askBeforeEveryWrite?: boolean;
  },
): Promise<void> {
  await page.addInitScript(({ streams, holdBeforeSeq, ask }) => {
    window.localStorage.setItem('atlas.agents.askBeforeEveryWrite', ask ? 'on' : 'off');
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    let releaseHold: (() => void) | null = null;
    const state: AgentTurnPlayerState = {
      requests: [],
      asksEveryWrite: [],
      applied: [],
      cancelled: 0,
      holding: false,
      release: () => { const go = releaseHold; releaseHold = null; go?.(); },
    };
    (window as unknown as PlayerWindow).__agentTurnPlayer = state;
    const stopped = new Map<string, () => void>();
    const stops = new Set<string>();
    const questions = new Map<number, (asks: boolean) => void>();
    let tickets = 0;

    /** Resolves when `wait` settles or the turn is stopped, whichever comes first. */
    const untilStopped = <T,>(requestId: string, wait: Promise<T>) => new Promise<T | undefined>((resolve) => {
      if (stops.has(requestId)) { resolve(undefined); return; }
      stopped.set(requestId, () => resolve(undefined));
      void wait.then(resolve);
    });

    type Said = AgentTurnEvent extends infer Event ? Event extends { seq: number } ? Omit<Event, 'seq'> : never : never;
    async function play(requestId: string, stream: AgentTurnEvent[], channel: { onmessage(event: AgentTurnEvent): void }, holdAt: number | undefined) {
      let seq = 0;
      const say = (event: Said) => channel.onmessage({ ...event, seq: ++seq } as AgentTurnEvent);
      say({ kind: 'undoOpened', unavailable: null });
      for (const [index, event] of stream.entries()) {
        if (event.seq === holdAt && !stops.has(requestId)) {
          state.holding = true;
          await untilStopped(requestId, new Promise<void>((resolve) => { releaseHold = resolve; }));
          state.holding = false;
        }
        if (stops.has(requestId)) {
          const rest = stream.slice(index);
          const recordedStop = rest.at(-1)?.kind === 'cancelled';
          for (const late of recordedStop ? rest : [{ seq: event.seq, kind: 'cancelled' } as AgentTurnEvent]) say(late);
          return;
        }
        say(event);
        if (event.kind !== 'toolCall' || event.gate !== 'write') continue;
        const question = questions.size + 1;
        const answered = new Promise<boolean>((resolve) => { questions.set(question, resolve); });
        say({ kind: 'settingAsked', question });
        if (await untilStopped(requestId, answered)) say({ kind: 'writeWaits', callId: event.callId, because: 'ask-every-write', files: null });
      }
    }

    internals.invoke = (command, args = {}) => {
      if (command === 'secret_status') return Promise.resolve({ provider: args.provider, stored: args.provider === 'anthropic', last4: 'abcd' });
      if (command === 'llm_chat_prepare') return Promise.resolve(`turn-${++tickets}`);
      if (command === 'llm_chat_cancel') {
        const requestId = String(args.requestId);
        if (!stops.has(requestId)) state.cancelled += 1;
        stops.add(requestId);
        stopped.get(requestId)?.();
        return Promise.resolve(true);
      }
      if (command === 'agent_turn') {
        const turnIndex = state.requests.length;
        state.requests.push(args.turn as AgentTurnRequest);
        const stream = streams[Math.min(turnIndex, streams.length - 1)] ?? [];
        return play(String(args.requestId), stream, args.events as { onmessage(event: AgentTurnEvent): void }, turnIndex === 0 ? holdBeforeSeq : undefined).then(() => null);
      }
      if (command === 'agent_turn_gate') {
        const answer = questions.get(Number(args.question));
        if (!answer) return Promise.resolve(false);
        state.asksEveryWrite.push(args.asksEveryWrite as boolean);
        answer(args.asksEveryWrite as boolean);
        return Promise.resolve(true);
      }
      if (command === 'vault_agent_apply_held') {
        state.applied.push(args as unknown as ApplyHeldArgs);
        return Promise.resolve({ isError: false, text: '' });
      }
      if (command === 'vault_agent_tools_close') return Promise.resolve(null);
      if (command === 'agent_undo_begin_turn') return Promise.resolve({ turnId: '1', cost: { files: 1, readFiles: 1, readBytes: 1, storedBytes: 1 }, elapsedMs: 0, storeBytes: 1 });
      if (command === 'agent_undo_tracks') return Promise.resolve((args.paths as unknown[]).map(() => true));
      if (command === 'agent_undo_close_group') return Promise.resolve(0);
      if (command === 'agent_undo_end_turn') return Promise.resolve(null);
      if (command === 'agent_undo_changes') return Promise.resolve({ conversationId: args.conversationId, groups: [], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] });
      return inner(command, args);
    };
  }, { streams: options.streams, holdBeforeSeq: options.holdBeforeSeq, ask: options.askBeforeEveryWrite ?? false });
}

export function agentTurnPlayerState(page: Page): Promise<Omit<AgentTurnPlayerState, 'release'>> {
  return page.evaluate(() => {
    const { requests, asksEveryWrite, applied, cancelled, holding } = (window as unknown as PlayerWindow).__agentTurnPlayer;
    return { requests, asksEveryWrite, applied, cancelled, holding };
  });
}

export function releaseAgentTurn(page: Page): Promise<void> {
  return page.evaluate(() => (window as unknown as PlayerWindow).__agentTurnPlayer.release());
}
