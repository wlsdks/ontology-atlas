import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AgentTurn, ScreenContextSnapshot } from '@/features/vault-agent';
import { AGENT_ROUND_CAP, type AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

import { foldTurnEvent, redrawsAfter, type VaultAgentNotices } from './turn-events';

/**
 * The same turn, before and after the move to Rust: every event stream the runner emits for a
 * recorded scenario (`goldens/event-streams.json`) folds to the turn the TypeScript loop recorded
 * for it (`goldens/typescript/turns.json`), with the departures Rust makes on purpose applied
 * (`goldens/rust-departures.json`).
 */

const GOLDENS = join(import.meta.dirname, '../../../../src-tauri/crates/vault-agent/src/llm/agent_turn/goldens');
const readGolden = <T,>(file: string) => JSON.parse(readFileSync(join(GOLDENS, file), 'utf8')) as T;

interface RecordedCase { provider: string; name: string; question: string; screenContext: ScreenContextSnapshot; turn: AgentTurn }
interface Departure {
  file: string;
  case: string;
  changes: ({ path: string; value: unknown } | { path: string; replace: { from: string; to: string } } | { path: string; remove: true })[];
}

const streams = readGolden<{ cases: { provider: string; name: string; events: AgentTurnEvent[] }[] }>('event-streams.json').cases;
const recorded = readGolden<{ cases: RecordedCase[] }>('typescript/turns.json').cases;
const departures = readGolden<{ departures: Departure[] }>('rust-departures.json').departures
  .filter((departure) => departure.file === 'turns.json');

/** The recorder's notice markers, so a folded turn reads as the recorded one. */
const NOTICES: VaultAgentNotices = {
  roundCap: '<notice:roundCap>',
  noToolCall: ({ round, cap }) => `<notice:noToolCall round=${round} cap=${cap}>`,
  outputLimit: '<notice:outputLimit>',
  aborted: '<notice:aborted>',
  networkFailed: '<notice:networkFailed>',
  timedOut: '<notice:timedOut>',
  rateLimited: '<notice:rateLimited>',
  rejected: '<notice:rejected>',
  providerError: '<notice:providerError>',
  modelUnknown: '<notice:modelUnknown>',
  keyUnreadable: '<notice:keyUnreadable>',
  modelInvalid: '<notice:modelInvalid>',
  auditBlocked: '<notice:auditBlocked>',
  answerUnrecorded: '<notice:answerUnrecorded>',
  cloudModel: '<notice:cloudModel>',
  cloudModelUnconfirmed: '<notice:cloudModelUnconfirmed>',
  providerRefused: '<notice:providerRefused>',
  modelStopped: '<notice:modelStopped>',
  modelWithoutTools: '<notice:modelWithoutTools>',
  failed: '<notice:failed>',
};

/** The recorded case as Rust means it: each `turn.*` change of each of its departures applied. */
function expectedTurn(entry: RecordedCase): AgentTurn {
  const turn = structuredClone(entry.turn) as unknown as Record<string, unknown>;
  const changes = departures
    .filter((candidate) => candidate.case === `${entry.provider} / ${entry.name}`)
    .flatMap((departure) => departure.changes);
  for (const change of changes) {
    if (!change.path.startsWith('turn.')) continue;
    // `events[2].paragraphs[0].text` as keys and indexes, as golden_tests.rs reads a path.
    const keys = change.path.slice('turn.'.length).split(/[.[\]]+/).filter(Boolean);
    const last = keys.pop()!;
    const holder = keys.reduce<Record<string, unknown>>((node, key) => node[key] as Record<string, unknown>, turn);
    if ('remove' in change) (holder as unknown as unknown[]).splice(Number(last), 1);
    else holder[last] = 'value' in change ? change.value : String(holder[last]).replace(change.replace.from, change.replace.to);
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

describe('the transcript redraws as a turn moves', () => {
  it('redraws when a call starts, when its row lands and when the turn ends, and not on a send or words alone', () => {
    const redrawn = streams
      .find((stream) => stream.provider === 'anthropic' && stream.name === 'tool-call-and-citation')!
      .events.filter(redrawsAfter)
      .map((event) => event.kind);
    expect(redrawn).toEqual(['toolCall', 'toolResult', 'done']);
  });
});

describe('a tool row stands from the moment its call starts', () => {
  it('reads running after the call and takes the result in its place', () => {
    const stream = streams.find((entry) => entry.provider === 'anthropic' && entry.name === 'tool-call-and-citation')!;
    const entry = recorded.find((candidate) => candidate.provider === 'anthropic' && candidate.name === 'tool-call-and-citation')!;
    const call = stream.events.findIndex((event) => event.kind === 'toolCall');
    const calling = stream.events.slice(0, call + 1).reduce((turn, event) => foldTurnEvent(turn, event, NOTICES), started(entry));
    const rows = calling.events.filter((event) => event.kind === 'toolLine');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ running: true });
    const landed = foldTurnEvent(calling, stream.events[call + 1]!, NOTICES);
    const landedRows = landed.events.filter((event) => event.kind === 'toolLine');
    expect(landedRows).toHaveLength(1);
    expect(landedRows[0]).not.toHaveProperty('running');
  });
});

describe('a reply cut at the output limit', () => {
  it('keeps the words that arrived and says under them that they stop short, and the turn ends done', () => {
    const entry = recorded.find((candidate) => candidate.provider === 'anthropic' && candidate.name === 'tool-call-and-citation')!;
    const events: AgentTurnEvent[] = [
      { seq: 0, kind: 'text', paragraphs: [{ text: 'The first half of', citations: [] }], grounding: 'unread', sources: [], nextStep: null },
      { seq: 1, kind: 'notice', code: 'output-limit', round: 1, cap: AGENT_ROUND_CAP },
      { seq: 2, kind: 'done' },
    ];
    const turn = events.reduce((folded, event) => foldTurnEvent(folded, event, NOTICES), started(entry));
    expect(turn.status).toBe('done');
    expect(turn.events.slice(-2).map((event) => event.kind)).toEqual(['assistant', 'notice']);
    expect(turn.events.at(-1)).toEqual({ kind: 'notice', code: 'output-limit', text: '<notice:outputLimit>' });
  });
});
