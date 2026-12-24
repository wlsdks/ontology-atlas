import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { rememberTool, rememberedTool } from '@/features/acp-session';

import { useRememberedTool } from './use-remembered-tool';

import {
  resetAgentDefaults,
  writeConversationRuntimeDefault,
} from '@/shared/lib/preferences/agent-default-preferences';

const kept = vi.hoisted(() => ({ runtimeId: null as string | null, folder: null as string | null, open: 0, openIn: '/notes' }));
vi.mock('./kept-panels', () => ({
  keptAwayRuntimeId: (folder: string) => (kept.folder === null || kept.folder === folder ? kept.runtimeId : null),
  keptPanels: { read: () => Array.from({ length: kept.open }, () => ({ props: { vaultRoot: kept.openIn } })) },
}));

const CLAUDE = { id: 'claude-acp' };
const CODEX = { id: 'codex-acp' };

interface Props {
  vaultRoot: string | null;
  runtimes: Array<{ id: string }>;
  held?: boolean;
}

function mount(initial: Props) {
  return renderHook(
    ({ vaultRoot, runtimes, held }: Props) => {
      const [runtimeId, setRuntimeId] = useState<string | null>(runtimes[0]?.id ?? null);
      const first = runtimes[0]?.id ?? null;
      const seated = runtimeId ?? first;
      const choose = useRememberedTool({ vaultRoot, runtimes, runtimeId: seated, setRuntimeId, held });
      return { runtimeId: seated, choose };
    },
    { initialProps: initial },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  resetAgentDefaults();
  kept.runtimeId = null;
  kept.folder = null;
  kept.open = 0;
  kept.openIn = '/notes';
});

describe('the tool last chosen in a folder', () => {
  it('is seated when the folder arrives after the tools, and again for another folder', () => {
    rememberTool('/notes', 'codex-acp');
    rememberTool('/other', 'claude-acp');
    const hook = mount({ vaultRoot: null, runtimes: [CLAUDE, CODEX] });
    expect(hook.result.current.runtimeId).toBe('claude-acp');

    hook.rerender({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] });
    expect(hook.result.current.runtimeId).toBe('codex-acp');

    hook.rerender({ vaultRoot: '/other', runtimes: [CLAUDE, CODEX] });
    expect(hook.result.current.runtimeId).toBe('claude-acp');
  });

  it("keeps the person's own pick and seats it the next time", () => {
    const hook = mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] });
    act(() => hook.result.current.choose('codex-acp'));
    expect(hook.result.current.runtimeId).toBe('codex-acp');
    expect(rememberedTool('/notes')).toBe('codex-acp');
    hook.unmount();

    expect(mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] }).result.current.runtimeId).toBe('codex-acp');
  });

  it('stays on the seated tool when the kept one is not usable, was asked for by name, or a conversation runs out of sight', () => {
    rememberTool('/notes', 'codex-acp');
    expect(mount({ vaultRoot: '/notes', runtimes: [CLAUDE] }).result.current.runtimeId).toBe('claude-acp');

    const asked = mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX], held: true });
    expect(asked.result.current.runtimeId).toBe('claude-acp');
    asked.rerender({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX], held: false });
    expect(asked.result.current.runtimeId).toBe('claude-acp');

    kept.runtimeId = 'claude-acp';
    expect(mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] }).result.current.runtimeId).toBe('claude-acp');
  });

  it('is seated beside a conversation that runs out of sight in another folder', () => {
    rememberTool('/notes', 'codex-acp');
    kept.runtimeId = 'claude-acp';
    kept.folder = '/other';
    expect(mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] }).result.current.runtimeId).toBe('codex-acp');
  });
});

describe('the app default tool', () => {
  it('seats the default in a folder with no choice of its own', () => {
    writeConversationRuntimeDefault('codex-acp');
    expect(mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] }).result.current.runtimeId).toBe('codex-acp');
  });

  it("gives way to the folder's own last choice", () => {
    rememberTool('/notes', 'claude-acp');
    writeConversationRuntimeDefault('codex-acp');
    expect(mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] }).result.current.runtimeId).toBe('claude-acp');
  });

  it('falls back to the first usable tool while the default is not ready, then seats it once ready', () => {
    writeConversationRuntimeDefault('codex-acp');
    const hook = mount({ vaultRoot: '/notes', runtimes: [CLAUDE] });
    expect(hook.result.current.runtimeId).toBe('claude-acp');
    hook.rerender({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] });
    expect(hook.result.current.runtimeId).toBe('codex-acp');
  });

  it('follows a changed default while no conversation is open, and not while one is', () => {
    const hook = mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] });
    act(() => writeConversationRuntimeDefault('codex-acp'));
    expect(hook.result.current.runtimeId).toBe('codex-acp');
    act(() => resetAgentDefaults());
    expect(hook.result.current.runtimeId).toBe('claude-acp');

    kept.open = 1;
    act(() => writeConversationRuntimeDefault('codex-acp'));
    expect(hook.result.current.runtimeId).toBe('claude-acp');
  });

  it('follows a changed default beside a conversation of another folder', () => {
    const hook = mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] });
    kept.open = 1;
    kept.openIn = '/other';
    act(() => writeConversationRuntimeDefault('codex-acp'));
    expect(hook.result.current.runtimeId).toBe('codex-acp');
  });

  it('is not remembered as the folder choice', () => {
    writeConversationRuntimeDefault('codex-acp');
    mount({ vaultRoot: '/notes', runtimes: [CLAUDE, CODEX] });
    expect(rememberedTool('/notes')).toBeNull();
  });
});
