import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAgentInstalled } from './use-agent-installed';

const detection = vi.hoisted(() => ({ states: [] as string[] }));
let emit: ((progress: unknown) => void) | null = null;

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: async () => detection.states.map((state) => ({ id: 'claude-acp', state })),
}));
vi.mock('./acp-doctor', async () => ({
  ...(await vi.importActual<typeof import('./acp-doctor')>('./acp-doctor')),
  listenInstallProgress: async (_runtimeId: string | null, onProgress: (progress: unknown) => void) => {
    emit = onProgress;
    return () => {
      emit = null;
    };
  },
}));

const progress = (job: string, stage: string) => ({ runtimeId: 'claude-acp', job, stage, received: null, total: null, note: null, at: Date.now() });
const settle = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  emit = null;
  detection.states = [];
});

describe('useAgentInstalled', () => {
  it('reads again when an install finishes, so a first agent installed in Atlas counts without a restart', async () => {
    const { result } = renderHook(() => useAgentInstalled());
    await settle();
    expect(result.current).toBe(false);

    detection.states = ['login-needed'];
    act(() => emit?.(progress('cli', 'installing')));
    act(() => emit?.(progress('adapter', 'done')));
    await settle();
    expect(result.current).toBe(false);

    act(() => emit?.(progress('cli', 'done')));
    await settle();
    expect(result.current).toBe(true);
  });

  it('reads again when the window regains focus, for an agent installed outside Atlas', async () => {
    const { result } = renderHook(() => useAgentInstalled());
    await settle();
    expect(result.current).toBe(false);

    detection.states = ['ready'];
    act(() => window.dispatchEvent(new Event('focus')));
    await settle();
    expect(result.current).toBe(true);
  });
});
