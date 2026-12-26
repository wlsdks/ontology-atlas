import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { standinTalk } from '@/tests/helpers/standin-talk';

import type { UseAcpSessionOptions } from '../held-session';
import { openTalk } from './talk-open';
import { useTalkSession } from './use-talk-session';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => true, Channel: class {} }));
vi.mock('use-intl', () => ({ useLocale: () => 'en' }));
afterEach(() => { cleanup(); invoke.mockReset(); });

async function codex(options: Partial<UseAcpSessionOptions> = {}, talk = standinTalk()) {
  const props = { runtimeId: 'codex-acp', runtimeLabel: 'Codex', vaultRoot: '/vault', ...options } as UseAcpSessionOptions;
  const hook = renderHook(() => useTalkSession(props, talk.wire));
  await act(async () => hook.result.current.start());
  return { talk, now: () => hook.result.current };
}

describe('a conversation with Codex', () => {
  it('opens Codex with the settings of the person: no model named and no instructions of its own', async () => {
    const { talk, now } = await codex();
    expect(now().choices.models.map(({ id }) => id)).toEqual(['the-persons']);
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(talk.did.opened[0]).toMatchObject({ program: 'codex', model: null, instructions: '', message: 'Write it down' });
  });

  it('opens nothing for a screen with rules of its own, or for a fix, and gives the words back', async () => {
    for (const options of [{ systemPromptAppendix: 'Cite every page.' }, { fixId: 'fix-1' }]) {
      const { talk, now } = await codex(options);
      let sent = true;
      await act(async () => { sent = await now().send('Write it down'); });
      expect(sent).toBe(false);
      expect(talk.did.opened).toEqual([]);
      expect(now().error).toContain('needs-claude-code');
    }
  });

  it('is never opened as Claude Code while Atlas cannot open Codex', async () => {
    expect(await openTalk({ program: 'codex' } as Parameters<typeof openTalk>[0])).toEqual({ kind: 'refused', why: 'talk-open-did-not-start' });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('takes up the latest conversation of its own program alone', async () => {
    const talk = standinTalk();
    talk.keep('of-claude', {});
    const { now } = await codex({ resumeLatest: true }, talk);
    expect(now().sessionId).not.toBe('of-claude');
    expect(talk.did.shown).toEqual([]);
    cleanup();
    talk.keep('of-codex', {}, { program: 'codex' } as never);
    await codex({ resumeLatest: true }, talk);
    expect(talk.did.shown).toEqual(['of-codex']);
  });
});
