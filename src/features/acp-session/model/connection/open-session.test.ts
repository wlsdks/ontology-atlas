import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AcpClient } from '../acp-client';
import type { AcpSessionChoices } from '../session-choices/acp-session-choices';

import { keptModelToApply, openSession, type SessionOpening } from './open-session';
import { sessionsInHand } from './sessions-in-hand';

const apart = vi.hoisted(() => new Set<string>());
vi.mock('../session-choices/remembered-choices', async (load) => ({
  ...await load<object>(),
  doesStandApart: (id: string) => apart.has(id),
  rememberStandsApart: (id: string) => apart.add(id),
}));
beforeEach(() => apart.clear());

function choicesOffering(modelIds: string[], currentModelId: string | null): AcpSessionChoices {
  return {
    models: modelIds.map((id) => ({ id, name: id, description: null })),
    currentModelId,
    modes: [],
    currentModeId: null,
    unverifiedModeIds: [],
    droppedModeCount: 0,
  };
}

describe('the model kept for a folder, applied to a new conversation', () => {
  it('applies it when this adapter offers it and the session is on another model', () => {
    expect(keptModelToApply(choicesOffering(['large', 'small'], 'small'), 'large')).toBe('large');
  });

  it('applies nothing when none was kept or the session already uses it', () => {
    expect(keptModelToApply(choicesOffering(['large'], null), null)).toBeNull();
    expect(keptModelToApply(choicesOffering(['large'], 'large'), 'large')).toBeNull();
  });

  it('leaves the adapter on its own model when the kept one is no longer offered', () => {
    expect(keptModelToApply(choicesOffering(['small'], 'small'), 'retired')).toBeNull();
    expect(keptModelToApply(choicesOffering([], null), 'large')).toBeNull();
  });
});

const ref = <T,>(current: T) => ({ current });

const THIS_PANEL = {};

/** Opens a session on a client that takes or refuses each mode, and keeps what it was asked. */
function open(runtimeId: string, fixStart: SessionOpening['fixStart'], options: { modeTaken?: boolean; gateTaken?: boolean; resumed?: boolean; first?: string; only?: string; apart?: boolean; asksEveryWrite?: boolean } = {}) {
  const client = {
    listSessions: vi.fn(async () => [{ sessionId: 'earlier', updatedAt: '2026-12-01T00:00:00Z' }, { sessionId: 'latest', updatedAt: '2026-12-02T00:00:00Z' }]),
    newSession: vi.fn(async () => ({ sessionId: 'new', choices: choicesOffering([], null) })),
    loadSession: vi.fn(async () => {
      if (options.only === 'gone') throw new Error('gone');
      return { sessionId: 'old', choices: choicesOffering([], null) };
    }),
    setMode: vi.fn(async (_session: string, mode: string) => (mode === 'read-only' ? options.gateTaken : options.modeTaken) !== false),
    setModel: vi.fn(async () => true),
    modeOf: () => null,
  };
  const diagnostics: string[] = [];
  const opened = openSession({
    client: client as unknown as AcpClient,
    runtimeId,
    vaultRoot: '/fixes/acme/leaf',
    mcpServers: [],
    hasVaultMcp: false,
    locale: 'en',
    rememberChoices: false,
    asksEveryWrite: () => options.asksEveryWrite === true,
    isStale: () => false,
    resumeIdRef: ref(options.resumed ? 'old' : null),
    resumeLatestRef: ref(options.first !== undefined),
    resumeFirstRef: ref<string | null>(options.first ?? options.only ?? null),
    standsApartRef: ref(options.apart === true),
    panel: THIS_PANEL,
    freshRequestedRef: ref(false),
    disposedRef: ref(false),
    systemPromptAppendixRef: ref(null),
    sessionIdRef: ref(null),
    shownSessionIdRef: ref(null),
    replayRef: ref(null),
    sessionConsentRef: ref(false),
    latestUserRequestRef: ref(null),
    setSessions: () => undefined,
    updateEvents: () => undefined,
    keepDiagnostic: (line) => diagnostics.push(line),
    fixStart,
  });
  return { client, opened, diagnostics };
}

describe('the permission gate raised on a new conversation', () => {
  it('puts Codex in read-only mode and shows that mode, not the one the session answered with', async () => {
    const { client, opened } = open('codex-acp', null);
    expect(await opened).toMatchObject({ gateRemovedMode: null, choices: { currentModeId: 'read-only' } });
    expect(client.setMode.mock.calls).toEqual([['new', 'read-only']]);
  });

  it('puts a resumed Codex conversation in read-only mode too, whatever mode it was left in', async () => {
    const { client, opened } = open('codex-acp', null, { resumed: true });
    expect(await opened).toMatchObject({ choices: { currentModeId: 'read-only' } });
    expect(client.setMode.mock.calls).toEqual([['old', 'read-only']]);
  });

  it('does not open when Codex refuses read-only mode, and says why', async () => {
    const refused = open('codex-acp', null, { gateTaken: false });
    await expect(refused.opened).rejects.toThrow('gate-mode-failed:read-only');
    expect(refused.diagnostics).toContain('gate-mode-failed:read-only');
  });

  it('moves no mode for Claude, whose settings already ask', async () => {
    const { client, opened } = open('claude-acp', null);
    await opened;
    expect(client.setMode).not.toHaveBeenCalled();
  });
});

const TOLD = { claudeCode: { emitRawSDKMessages: [
  { type: 'system', subtype: 'session_state_changed' }, { type: 'system', subtype: 'background_tasks_changed' },
] } };

describe('what a conversation asks its agent to tell', () => {
  it('is whether Claude works and what it waits for, new and reopened', async () => {
    const fresh = open('claude-acp', null);
    await fresh.opened;
    expect(fresh.client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: TOLD }));
    const resumed = open('claude-acp', null, { resumed: true });
    await resumed.opened;
    expect(resumed.client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ meta: TOLD }));
  });

  it('is nothing of an agent that has no words for it', async () => {
    const { client, opened } = open('codex-acp', null);
    await opened;
    expect(client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: null }));
  });
});

describe('a fix session, opened so its commands run in the agent\'s own sandbox', () => {
  const CLAUDE = {
    sessionMeta: { claudeCode: { options: { settings: { sandbox: { enabled: true } } } } },
    mode: 'default',
  };
  /** Beside the sandbox, what every Claude conversation asks to be told: that the agent works, and what it waits for. */
  const ASKED = { claudeCode: { ...CLAUDE.sessionMeta.claudeCode, ...TOLD.claudeCode } };

  it('sends Claude its sandbox settings with the new conversation, then the default mode', async () => {
    const { client, opened } = open('claude-acp', CLAUDE);
    expect(await opened).toMatchObject({ fixSandboxed: true, gateRemovedMode: null, choices: { currentModeId: 'default' } });
    expect(client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: ASKED }));
    expect(client.setMode.mock.calls).toEqual([['new', 'default']]);
  });

  it('moves Codex from its gated read-only mode to workspace-write, said as Atlas\'s choice, not the agent\'s', async () => {
    const { client, opened } = open('codex-acp', { sessionMeta: null, mode: 'workspace-write' });
    expect(await opened).toMatchObject({ fixSandboxed: true, gateRemovedMode: null });
    expect(client.setMode.mock.calls).toEqual([['new', 'read-only'], ['new', 'workspace-write']]);
    expect(client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: null }));
  });

  it('leaves Codex in read-only mode while every write must ask, since workspace-write never does', async () => {
    const { client, opened } = open('codex-acp', { sessionMeta: null, mode: 'workspace-write' }, { asksEveryWrite: true });
    expect(await opened).toMatchObject({ fixSandboxed: false, choices: { currentModeId: 'read-only' } });
    expect(client.setMode.mock.calls).toEqual([['new', 'read-only']]);
  });

  it('reopens a resumed conversation with the same settings and sets its mode again, whatever mode it came back in', async () => {
    const { client, opened } = open('claude-acp', CLAUDE, { resumed: true });
    expect(await opened).toMatchObject({ fixSandboxed: true });
    expect(client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ meta: ASKED }));
    expect(client.setMode.mock.calls).toEqual([['old', 'default']]);
  });

  it('reopens the conversation asked for before the latest, and the latest once the agent no longer lists it', async () => {
    for (const [first, reopened] of [['earlier', 'earlier'], ['deleted', 'latest']] as const) {
      const { client, opened } = open('claude-acp', null, { first });
      await opened;
      expect(client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: reopened }));
    }
  });

  it('does not open when Claude refuses the mode, since it might approve for itself', async () => {
    const refused = open('claude-acp', CLAUDE, { modeTaken: false });
    await expect(refused.opened).rejects.toThrow('fix-mode-failed:default');
  });

  it('asks for each command when Codex refuses workspace-write, its gated read-only mode standing', async () => {
    const refused = open('codex-acp', { sessionMeta: null, mode: 'workspace-write' }, { modeTaken: false });
    expect(await refused.opened).toMatchObject({ fixSandboxed: false, choices: { currentModeId: 'read-only' } });
    expect(refused.diagnostics).toContain('fix-mode-failed:workspace-write');
  });

  it('moves no mode for an agent Atlas cannot start sandboxed', async () => {
    const unknown = open('gemini', null);
    expect(await unknown.opened).toMatchObject({ fixSandboxed: false });
    expect(unknown.client.setMode).not.toHaveBeenCalled();
    expect(unknown.client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: null }));
  });
});

describe('a conversation about one matter of its own', () => {
  it('is never the folder\'s latest for another panel, and is still opened by its id', async () => {
    apart.add('latest');
    const dock = open('claude-acp', null, { first: 'none-listed' });
    await dock.opened;
    expect(dock.client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'earlier' }));
    const asked = open('claude-acp', null, { first: 'latest' });
    await asked.opened;
    expect(asked.client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'latest' }));
  });

  it('opens no conversation another panel shows by itself, and does where a person asks for it', async () => {
    const other = {};
    sessionsInHand.take(other, 'latest');
    const next = open('claude-acp', null, { first: 'none-listed' });
    await next.opened;
    expect(next.client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'earlier' }));
    const asked = open('claude-acp', null, { first: 'latest' });
    await asked.opened;
    expect(asked.client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'latest' }));
    sessionsInHand.letGo(other);
  });

  it('is remembered as it begins, before a word is said in it, and not one a person opened there', async () => {
    await open('claude-acp', null, { apart: true }).opened;
    expect(apart.has('new')).toBe(true);
    await open('claude-acp', null, { resumed: true, apart: true }).opened;
    expect(apart.has('old')).toBe(false);
  });
});

describe('a conversation asked for alone', () => {
  it('is opened by its id, not looked up in a list whose latest may be about something else', async () => {
    const { client, opened } = open('claude-acp', null, { only: 'unlisted' });
    await opened;
    expect(client.listSessions).not.toHaveBeenCalled();
    expect(client.loadSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'unlisted' }));
  });

  it('gives way to a blank one when it cannot be loaded', async () => {
    const { client, opened } = open('claude-acp', null, { only: 'gone' });
    expect(await opened).not.toBeNull();
    expect(client.loadSession).toHaveBeenCalledTimes(1);
    expect(client.newSession).toHaveBeenCalledTimes(1);
  });
});
