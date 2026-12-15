import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AgentTurn, ScreenContextSnapshot } from '@/features/vault-agent';
import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

import { foldTurnEvent, redrawsAfter, type VaultAgentNotices } from './turn-events';

/**
 * The same turn, before and after the move to Rust: every event stream the runner emits for a
 * recorded scenario (`goldens/event-streams.json`) folds to the turn the TypeScript loop recorded
 * for it (`goldens/typescript/turns.json`), with the departures Rust makes on purpose applied
 * (`goldens/rust-departures.json`).
 */

const GOLDENS = join(import.meta.dirname, '../../../../src-tauri/src/llm/agent_turn/goldens');
const readGolden = <T,>(file: string) => JSON.parse(readFileSync(join(GOLDENS, file), 'utf8')) as T;

interface RecordedCase { provider: string; name: string; question: string; screenContext: ScreenContextSnapshot; turn: AgentTurn }
interface Departure {
  file: string;
  case: string;
  changes: ({ path: string; value: unknown } | { path: string; replace: { from: string; to: string } })[];
}

const streams = readGolden<{ cases: { provider: string; name: string; events: AgentTurnEvent[] }[] }>('event-streams.json').cases;
const recorded = readGolden<{ cases: RecordedCase[] }>('typescript/turns.json').cases;
const departures = readGolden<{ departures: Departure[] }>('rust-departures.json').departures
  .filter((departure) => departure.file === 'turns.json');

/** The recorder's notice markers, so a folded turn reads as the recorded one. */
const NOTICES: VaultAgentNotices = {
  roundCap: '<notice:roundCap>',
  noToolCall: ({ round, cap }) => `<notice:noToolCall round=${round} cap=${cap}>`,
  aborted: '<notice:aborted>',
  networkFailed: '<notice:networkFailed>',
  timedOut: '<notice:timedOut>',
  rateLimited: '<notice:rateLimited>',
  rejected: '<notice:rejected>',
  auditBlocked: '<notice:auditBlocked>',
  cloudModel: '<notice:cloudModel>',
  cloudModelUnconfirmed: '<notice:cloudModelUnconfirmed>',
  providerRefused: '<notice:providerRefused>',
  failed: '<notice:failed>',
};

/** The recorded case as Rust means it: each `turn.*` change of its departure applied. */
function expectedTurn(entry: RecordedCase): AgentTurn {
  const turn = structuredClone(entry.turn) as unknown as Record<string, unknown>;
  const departure = departures.find((candidate) => candidate.case === `${entry.provider} / ${entry.name}`);
  for (const change of departure?.changes ?? []) {
    if (!change.path.startsWith('turn.')) continue;
    const keys = change.path.slice('turn.'.length).split('.');
    const last = keys.pop()!;
    const holder = keys.reduce<Record<string, unknown>>((node, key) => node[key] as Record<string, unknown>, turn);
    holder[last] = 'value' in change ? change.value : String(holder[last]).replace(change.replace.from, change.replace.to);
  }
  return turn as unknown as AgentTurn;
}

function started(entry: RecordedCase): AgentTurn {
  return {
    id: '<turn-id>',
    events: [{ kind: 'user', text: entry.question, screenContext: entry.screenContext }],
    roundsUsed: 0,
    sentChars: 0,
    auditCount: 0,
    status: 'running',
  };
}

describe('a runner event stream folds to the turn the TypeScript loop recorded', () => {
  it('pairs every recorded scenario with exactly one stream', () => {
    const key = (entry: { provider: string; name: string }) => `${entry.provider} / ${entry.name}`;
    expect(streams.map(key).sort()).toEqual(recorded.map(key).sort());
  });

  for (const stream of streams) {
    it(`${stream.provider} / ${stream.name}`, () => {
      const entry = recorded.find((candidate) => candidate.provider === stream.provider && candidate.name === stream.name)!;
      const folded = stream.events.reduce((turn, event) => foldTurnEvent(turn, event, NOTICES), started(entry));
      expect(folded).toEqual(expectedTurn(entry));
    });
  }
});

describe('the transcript redraws where it always has', () => {
  it('redraws when a tool row lands and when the turn ends, and not on a send or words alone', () => {
    const redrawn = streams
      .find((stream) => stream.provider === 'anthropic' && stream.name === 'tool-call-and-citation')!
      .events.filter(redrawsAfter)
      .map((event) => event.kind);
    expect(redrawn).toEqual(['toolResult', 'done']);
  });
});
