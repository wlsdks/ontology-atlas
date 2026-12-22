import { describe, expect, it } from 'vitest';

import { AGENT_CLIENTS } from '@/entities/vault-session';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import { chatLaneOf } from './agent-paths';
import { chatAgentListOf, chatStepsOf, nextStepOf, selectedEntryOf } from './chat-agents';

/** As detection answers: a program found on this computer has its path. */
const PROGRAM_FOUND = new Set<AcpRuntimeStatus['state']>(['ready', 'login-needed', 'login-unknown', 'node-missing', 'uvx-missing']);

function runtime(id: string, state: AcpRuntimeStatus['state'], extra: Partial<AcpRuntimeStatus> = {}): AcpRuntimeStatus {
  return {
    id, label: id, description: '', website: null, license: null, verified: true, icon: null, brandInk: null,
    launchKind: 'npx', state, cliPath: PROGRAM_FOUND.has(state) ? `/usr/local/bin/${id}` : null, adapterPath: null,
    adapterPackage: null, isolated: true, installable: false, ...extra,
  };
}

const ids = (entries: readonly { id: string }[]) => entries.map((entry) => entry.id);

describe('chat agent list', () => {
  it('splits by presence and leads each group with the MCP targets, then the featured, then registry order', () => {
    const list = chatAgentListOf(
      [
        runtime('zeta', 'ready'),
        runtime('gemini', 'cli-missing'),
        runtime('codex-acp', 'node-missing'),
        runtime('alpha', 'cli-missing'),
        runtime('claude-acp', 'login-needed'),
        runtime('cursor', 'cli-unknown'),
      ],
      AGENT_CLIENTS,
      true,
    );
    expect(ids(list.here)).toEqual(['claude-acp', 'codex-acp', 'zeta']);
    expect(ids(list.available)).toEqual(['cursor', 'gemini', 'alpha']);
    expect(list.here[0]!.label).toBe('Claude Code');
    expect(list.here[2]!.client).toBeNull();
  });

  it('counts an agent as on this computer only when its program is', () => {
    // An adapter waiting on Node.js with no program of its own: the detail would say "not found".
    const list = chatAgentListOf([runtime('gemini', 'node-missing', { cliPath: null })], AGENT_CLIENTS, true);
    expect(ids(list.here)).toEqual([]);
    expect(ids(list.available)).toEqual(['gemini']);
  });

  it('sets apart the agents no install brings into a chat here, installed or not', () => {
    const list = chatAgentListOf(
      [runtime('zeta', 'ready', { isolated: false }), runtime('gemini', 'cli-missing', { isolated: false }), runtime('claude-acp', 'ready')],
      AGENT_CLIENTS,
      true,
    );
    expect(ids(list.here)).toEqual(['claude-acp']);
    expect(ids(list.available)).toEqual([]);
    expect(ids(list.notHere)).toEqual(['gemini', 'zeta']);
    // Installed or not, the row says the one thing true of it here, never "Install needed".
    expect(new Set(list.notHere.map((entry) => entry.lane.reason))).toEqual(new Set(['noInAppChatYet']));
  });

  it('keeps a selection that still exists, else falls back to the first on this computer, then the first of all', () => {
    const list = chatAgentListOf([runtime('gemini', 'cli-missing'), runtime('zeta', 'ready')], AGENT_CLIENTS, true);
    expect(selectedEntryOf(list, 'gemini')?.id).toBe('gemini');
    expect(selectedEntryOf(list, 'gone')?.id).toBe('zeta');
    expect(selectedEntryOf(chatAgentListOf([runtime('gemini', 'cli-missing')], AGENT_CLIENTS, true), null)?.id).toBe('gemini');
    expect(selectedEntryOf({ here: [], available: [], notHere: [] }, null)).toBeNull();
  });
});

describe('steps to a chat', () => {
  const stepsOf = (state: AcpRuntimeStatus['state'], extra: Partial<AcpRuntimeStatus> = {}, loginChecked = true) =>
    chatStepsOf(chatLaneOf(runtime('claude-acp', state, extra), loginChecked));
  const states = (steps: ReturnType<typeof chatStepsOf>) => steps?.map((step) => step.state);

  it('stands at chat once ready, at sign-in while signed out or unconfirmed, at install while absent', () => {
    expect(states(stepsOf('ready'))).toEqual(['done', 'done', 'current']);
    expect(states(stepsOf('login-needed'))).toEqual(['done', 'current', 'todo']);
    expect(states(stepsOf('login-unknown'))).toEqual(['done', 'current', 'todo']);
    expect(states(stepsOf('cli-missing'))).toEqual(['current', 'todo', 'todo']);
    expect(states(stepsOf('node-missing'))).toEqual(['current', 'todo', 'todo']);
  });

  it('notes only the steps reached, never one still to come', () => {
    expect(stepsOf('login-needed')?.map((step) => step.note)).toEqual(['found', 'signIn', null]);
    expect(stepsOf('node-missing')?.map((step) => step.note)).toEqual(['needsNode', null, null]);
  });

  it('has no steps for an agent the app cannot chat with', () => {
    expect(stepsOf('ready', { isolated: false })).toBeNull();
  });
});

describe('next step', () => {
  it('names one thing to do for each lane', () => {
    expect(nextStepOf(chatLaneOf(runtime('claude-acp', 'ready'), true), false)).toBe('chat');
    expect(nextStepOf(chatLaneOf(runtime('claude-acp', 'login-unknown'), false), false)).toBe('checking');
    expect(nextStepOf(chatLaneOf(runtime('claude-acp', 'login-unknown'), true), false)).toBe('loginUnconfirmed');
    expect(nextStepOf(chatLaneOf(runtime('codex-acp', 'node-missing'), true), false)).toBe('needsNode');
    expect(nextStepOf(chatLaneOf(runtime('gemini', 'cli-unknown', { website: 'https://example.com' }), true), false)).toBe('cantDetect');
  });

  it('splits a sign-in by who holds it: the app, the terminal with a known command, or the agent\'s guide', () => {
    const codex = chatLaneOf(runtime('codex-acp', 'login-needed', { website: 'https://example.com' }), true);
    expect(nextStepOf(codex, true)).toBe('signInTerminal');
    expect(nextStepOf(codex, false)).toBe('signInGuide');
  });

  it('installs into the app only where the lane offers it, else points to the guide', () => {
    const here = chatLaneOf(runtime('gemini', 'cli-missing', { isolated: false, installable: true }), true);
    expect(nextStepOf(here, false)).toBe('installHere');
    expect(nextStepOf(chatLaneOf(runtime('gemini', 'cli-missing', { website: 'https://example.com' }), true), false)).toBe('installGuide');
  });

  it('sends an agent with no in-app chat to MCP', () => {
    expect(nextStepOf(chatLaneOf(null, true), false)).toBe('noChat');
    expect(nextStepOf(chatLaneOf(runtime('gemini', 'ready', { isolated: false }), true), false)).toBe('noChat');
  });
});
