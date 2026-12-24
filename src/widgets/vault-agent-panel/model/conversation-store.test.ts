import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/lib/llm-connection/tauri-vault-agent-tools', () => ({ closeVaultAgentTools: async () => undefined }));

import type { AgentToolApproval, AgentTurn } from '@/features/vault-agent';

import { runningTurns } from '@/shared/lib/agent-chat/running-turns';

import { connectionKey, conversations, type AgentConnection } from './conversation-store';

const FOLDER = '/vault';
const ANTHROPIC: AgentConnection = { provider: 'anthropic', localEndpoint: null };
const OPENAI: AgentConnection = { provider: 'openai', localEndpoint: null };
const local = (model: string): AgentConnection => ({ provider: 'local', localEndpoint: { baseUrl: 'http://localhost:11434', model } });
const accept = (connection: AgentConnection) => conversations.accept(FOLDER, connectionKey(connection)!);
const accepted = () => conversations.read(FOLDER).accepted;
const TURN = { id: 't1', events: [] } as unknown as AgentTurn;

function consent() {
  conversations.connect(FOLDER, ANTHROPIC);
  accept(ANTHROPIC);
}

beforeEach(() => conversations.reset());

describe('the consent of a conversation', () => {
  it('is asked again for every newly chosen connection, and switching back carries nothing over', () => {
    conversations.connect(FOLDER, ANTHROPIC);
    accept(ANTHROPIC);
    conversations.connect(FOLDER, { ...ANTHROPIC });
    expect(accepted()).toBe(true);
    for (const between of [OPENAI, local('llama3.2'), null]) {
      conversations.connect(FOLDER, between);
      expect(accepted()).toBe(false);
      conversations.connect(FOLDER, ANTHROPIC);
      expect(accepted()).toBe(false);
      accept(ANTHROPIC);
    }
    conversations.connect(FOLDER, local('llama3.2'));
    accept(local('llama3.2'));
    conversations.connect(FOLDER, local('qwen3'));
    expect(accepted()).toBe(false);
  });

  it('ignores a press on a sheet that named a connection no longer chosen', () => {
    conversations.connect(FOLDER, OPENAI);
    accept(ANTHROPIC);
    expect(accepted()).toBe(false);
  });
});

it('tells the other screens of the turn that runs, with its Stop, until it ends', () => {
  const told: number[] = [];
  const quiet = runningTurns.subscribe(() => told.push(runningTurns.read().length));
  conversations.connect(FOLDER, local('llama3.2'));
  accept(local('llama3.2'));
  const running = conversations.begin(FOLDER, TURN)!;
  conversations.leaveOpen(FOLDER, true);
  const { id, runStartedAt } = conversations.read(FOLDER);
  const [turn] = runningTurns.read();
  expect(turn).toMatchObject({ conversation: `built-in:${id}`, agent: 'llama3.2', folder: FOLDER, startedAtMs: runStartedAt });
  turn!.stop();
  expect(running.signal.aborted).toBe(true);
  expect(told).toEqual([1, 0]);
  quiet();
});

it('starts no turn before the person has consented', () => {
  conversations.connect(FOLDER, ANTHROPIC);
  expect(conversations.begin(FOLDER, TURN)).toBeNull();
  accept(ANTHROPIC);
  expect(conversations.begin(FOLDER, TURN)).not.toBeNull();
});

it.each([
  ['answerer', () => conversations.connect(FOLDER, OPENAI)],
  ['permission', () => conversations.withdraw(FOLDER)],
  ['permission', () => conversations.withdrawAllBut('/other')],
  ['stopped', () => conversations.endForFolder(FOLDER)],
  [undefined, () => conversations.cancelCard(FOLDER)],
] as const)('keeps why a waiting card went: %s', (wentBecause, end) => {
  consent();
  const card: AgentToolApproval = { id: 'a1', status: 'pending', calls: [], reason: 'policy' };
  conversations.change(FOLDER, conversations.read(FOLDER).id, () => ({ approval: card }));
  end();
  expect(conversations.read(FOLDER).approval).toEqual({ ...card, status: 'cancelled', wentBecause });
});

describe('whether a page that opens shows the conversation', () => {
  it('shows one that runs, whatever its panel was, and a finished one only when it was left open', () => {
    expect(conversations.comesBack(FOLDER)).toBe(false);
    consent();
    const running = conversations.begin(FOLDER, TURN)!;
    expect(conversations.comesBack(FOLDER)).toBe(true);
    conversations.end(FOLDER, running);
    expect(conversations.comesBack(FOLDER)).toBe(false);
    conversations.leaveOpen(FOLDER, true);
    expect(conversations.comesBack(FOLDER)).toBe(true);
    conversations.forget(FOLDER);
    expect(conversations.comesBack(FOLDER)).toBe(false);
  });
});

it('draws nothing of a turn that outlived its forgotten conversation', () => {
  consent();
  conversations.begin(FOLDER, TURN);
  const { id } = conversations.read(FOLDER);
  conversations.forget(FOLDER);
  conversations.change(FOLDER, id, () => ({ turns: [TURN] }));
  expect(conversations.read(FOLDER).turns).toEqual([]);
});
