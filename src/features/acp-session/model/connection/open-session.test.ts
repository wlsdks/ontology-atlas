import { describe, expect, it, vi } from 'vitest';

import type { AcpClient } from '../acp-client';
import type { AcpSessionChoices } from '../session-choices/acp-session-choices';

import { keptModelToApply, openSession, type SessionOpening } from './open-session';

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

describe('a fix session, opened so its commands run in the agent\'s own sandbox', () => {
  const ref = <T,>(current: T) => ({ current });
  const CLAUDE = {
    sessionMeta: { claudeCode: { options: { settings: { sandbox: { enabled: true } } } } },
    mode: 'default',
  };

  function open(runtimeId: string, fixStart: SessionOpening['fixStart'], options: { modeTaken?: boolean; resumed?: boolean } = {}) {
    const client = {
      newSession: vi.fn(async () => ({ sessionId: 'new', choices: choicesOffering([], null) })),
      loadSession: vi.fn(async () => ({ sessionId: 'old', choices: choicesOffering([], null) })),
      setMode: vi.fn(async (_session: string, mode: string) => mode === 'read-only' || options.modeTaken !== false),
      setModel: vi.fn(async () => true),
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
      isStale: () => false,
      resumeIdRef: ref(options.resumed ? 'old' : null),
      resumeLatestRef: ref(false),
      freshRequestedRef: ref(false),
      disposedRef: ref(false),
      idleStoppedSessionIdRef: ref(null),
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

  it('sends Claude its sandbox settings with the new conversation, then the default mode', async () => {
    const { client, opened } = open('claude-acp', CLAUDE);
    expect(await opened).toMatchObject({ fixSandboxed: true, gateRemovedMode: null, choices: { currentModeId: 'default' } });
    expect(client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: CLAUDE.sessionMeta }));
    expect(client.setMode.mock.calls).toEqual([['new', 'default']]);
  });

  it('moves Codex from its gated read-only mode to workspace-write, said as Atlas\'s choice, not the agent\'s', async () => {
    const { client, opened } = open('codex-acp', { sessionMeta: null, mode: 'workspace-write' });
    expect(await opened).toMatchObject({ fixSandboxed: true, gateRemovedMode: null });
    expect(client.setMode.mock.calls).toEqual([['new', 'read-only'], ['new', 'workspace-write']]);
    expect(client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: null }));
  });

  it('falls back to asking for each command when the mode is refused, a conversation is resumed, or there is no start', async () => {
    const refused = open('claude-acp', CLAUDE, { modeTaken: false });
    expect(await refused.opened).toMatchObject({ fixSandboxed: false });
    expect(refused.diagnostics).toContain('fix-mode-failed:default');

    const resumed = open('claude-acp', CLAUDE, { resumed: true });
    expect(await resumed.opened).toMatchObject({ fixSandboxed: false });
    expect(resumed.client.setMode).not.toHaveBeenCalled();

    const unknown = open('gemini', null);
    expect(await unknown.opened).toMatchObject({ fixSandboxed: false });
    expect(unknown.client.setMode).not.toHaveBeenCalled();
    expect(unknown.client.newSession).toHaveBeenCalledWith(expect.objectContaining({ meta: null }));
  });
});
