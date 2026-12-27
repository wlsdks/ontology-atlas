import { describe, expect, it } from 'vitest';

import { AGENT_CLIENTS } from '@/entities/vault-session';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import { chatAgentListOf } from './chat-agents';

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
  it('puts the ones on this computer first, and leads each part with the MCP targets, then the featured, then by name', () => {
    const list = chatAgentListOf(
      [
        runtime('zeta', 'ready'),
        runtime('gemini', 'cli-missing'),
        runtime('codex-acp', 'cli-missing'),
        runtime('alpha', 'cli-missing'),
        runtime('claude-acp', 'login-needed'),
        runtime('cursor', 'cli-unknown'),
      ],
      AGENT_CLIENTS,
      true,
    );
    expect(ids(list.chats)).toEqual(['claude-acp', 'codex-acp']);
    expect(ids(list.here)).toEqual(['zeta']);
    expect(ids(list.others)).toEqual(['cursor', 'gemini', 'alpha']);
    expect(list.chats[0]!.label).toBe('Claude');
    expect(list.here[0]!.client).toBeNull();
  });

  it('counts an agent as on this computer only when its program is', () => {
    // An adapter waiting on Node.js with no program of its own: the detail would say "not found".
    const list = chatAgentListOf([runtime('gemini', 'node-missing', { cliPath: null }), runtime('zeta', 'ready')], AGENT_CLIENTS, true);
    expect(ids(list.here)).toEqual(['zeta']);
    expect(ids(list.others)).toEqual(['gemini']);
  });

  it('sets apart the agents no install brings into a chat here, the ones on this computer from the rest', () => {
    const list = chatAgentListOf(
      [runtime('zeta', 'ready'), runtime('gemini', 'cli-missing'), runtime('claude-acp', 'ready')],
      AGENT_CLIENTS,
      true,
    );
    expect(ids(list.chats)).toEqual(['claude-acp']);
    expect(ids(list.here)).toEqual(['zeta']);
    expect(ids(list.others)).toEqual(['gemini']);
    // Installed or not, the row says the one thing true of it here, never "Install needed".
    expect(new Set([...list.here, ...list.others].map((entry) => entry.lane.reason))).toEqual(new Set(['noInAppChatYet']));
  });

  it('says how each program comes here, and never that one is missing which it cannot look for', () => {
    const away = { cliPath: null } as const;
    const wayOf = (state: AcpRuntimeStatus['state'], extra: Partial<AcpRuntimeStatus> = {}) =>
      chatAgentListOf([runtime('goose', state, { ...away, ...extra })], AGENT_CLIENTS, true).others[0]?.install;
    expect(wayOf('cli-missing', { installable: true })).toBe('app');
    expect(wayOf('cli-missing')).toBe('guide');
    expect(wayOf('binary-missing')).toBe('guide');
    // These name Node.js, uv or a program nobody recorded, and say nothing of the agent's own.
    for (const state of ['cli-unknown', 'node-missing', 'uvx-missing'] as const) expect(wayOf(state)).toBe('unknown');
  });
});
