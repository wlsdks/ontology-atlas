import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import type { CompileTurnEnd, CompileTurnRequest } from '@/features/vault-agent/model/compile/compile-turn-protocol';
import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

/**
 * The app's local Compile turn inside the faked app runtime of a browser spec. Each `compile_turn`
 * replays the events and the end the Rust turn gave for the same folder and request
 * (`goldens/compile-streams.json`), and refuses a request that differs from the recorded one. What
 * the turn reads, sends and proposes is proven in `src-tauri/crates/vault-agent/src/llm/agent_turn/compile/`.
 */

const read = <T,>(path: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../..', path), 'utf8')) as T;
const scripts = read<{ turns: { name: string; mtime: number; files: Record<string, string>; turn: Omit<CompileTurnRequest, 'brief' | 'vaultPath'> }[] }>('tests/fixtures/local-compile-turns.json').turns;
const streams = read<{ turns: { name: string; events: AgentTurnEvent[]; end: CompileTurnEnd }[] }>('src-tauri/crates/vault-agent/src/llm/agent_turn/goldens/compile-streams.json').turns;

export type CompileTurnName = 'records' | 'release-date';

export interface CompileTurnPlayerState {
  requests: CompileTurnRequest[];
  cancelled: number;
}

type PlayerWindow = Window & { __compileTurnPlayer: CompileTurnPlayerState };

/** The folder a recorded turn ran over. */
export function compileTurnFiles(name: CompileTurnName): Record<string, string> {
  return { ...scripts.find((entry) => entry.name === name)!.files };
}

/** The time every file of a recorded turn's folder carried. */
export function compileTurnMtime(name: CompileTurnName): number {
  return scripts.find((entry) => entry.name === name)!.mtime;
}

/** The request a recorded turn answered, with the events and the end the app gave for it. */
export function recordedCompileTurn(name: CompileTurnName) {
  return { turn: scripts.find((entry) => entry.name === name)!.turn, ...streams.find((entry) => entry.name === name)! };
}

/** What a request must share with the recorded one for the recording to answer it. */
export function comparableCompileTurn({ baseUrl, model, targets, reviewPages, sources, pages }: Omit<CompileTurnRequest, 'brief' | 'vaultPath'>): string {
  return JSON.stringify({ baseUrl, model, targets, reviewPages, sources, pages });
}

/** Installed after the spec's own runtime. With `null` the turn stays open until Stop. */
export async function installCompileTurnPlayer(page: Page, name: CompileTurnName | null): Promise<void> {
  const recorded = name === null ? null : recordedCompileTurn(name);
  await page.addInitScript((recording) => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const state: CompileTurnPlayerState = { requests: [], cancelled: 0 };
    (window as unknown as PlayerWindow).__compileTurnPlayer = state;
    const stops = new Map<string, () => void>();
    let tickets = 0;
    const comparable = ({ baseUrl, model, targets, reviewPages, sources, pages }: Omit<CompileTurnRequest, 'brief' | 'vaultPath'>) =>
      JSON.stringify({ baseUrl, model, targets, reviewPages, sources, pages });
    internals.invoke = (command, args = {}) => {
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
      if (comparable(turn) !== comparable(recording.turn)) {
        return Promise.reject(new Error(`Not the recorded turn: ${comparable(turn)}`));
      }
      const channel = args.events as { onmessage(event: AgentTurnEvent): void };
      const played = (async () => {
        for (const event of recording.events) {
          channel.onmessage(event);
          await Promise.resolve();
        }
        return recording.end;
      })();
      return Promise.race([stopped, played]);
    };
  }, recorded);
}

export function compileTurnPlayerState(page: Page): Promise<CompileTurnPlayerState> {
  return page.evaluate(() => (window as unknown as PlayerWindow).__compileTurnPlayer);
}
