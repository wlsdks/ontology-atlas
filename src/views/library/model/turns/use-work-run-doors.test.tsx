// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { workRuns, type TurnRunDoor } from '@/features/work-run';

import { useWorkRunDoors } from './use-work-run-doors';

const FOLDER = 'local:launch';
const ROOT = '/Users/probe/launch';

const begin = (door: TurnRunDoor, owner: string) => workRuns.beginTurn({
  folder: FOLDER, folderName: 'launch', owner, runtimeId: 'claude-acp', agent: 'Claude Agent', door, request: '', startedAt: 1_000,
});
const end = (id: number) => workRuns.finishTurn(id, { outcome: 'completed', events: [], vaultRoot: ROOT }, 2_000);
const turnOf = (id: number) => {
  const entry = workRuns.read().runs.get(`turn:${id}`);
  return entry?.kind === 'turn' ? entry.run : null;
};

function mountLibraryDoors(writingTurn: ReturnType<typeof turnOf> = null) {
  const setAgentOpen = vi.fn();
  const setAgentRuntime = vi.fn();
  const choose = vi.fn();
  renderHook(() => useWorkRunDoors({ hasFolder: true, workVaultScope: FOLDER, writingTurn, choose, setAgentOpen, setAgentRuntime }));
  return { setAgentOpen, choose };
}

afterEach(() => workRuns.reset());

describe('the Library takes only its own turns', () => {
  it('leaves an Unknowns turn door for Unknowns and still opens its own', async () => {
    const settle = begin('settle', `unknowns:${ROOT}:claude-acp`);
    const library = mountLibraryDoors();
    workRuns.openTurnDoor({ turnId: settle, kind: 'conversation' });
    await Promise.resolve();
    expect(workRuns.read().turnDoor?.turnId).toBe(settle);
    expect(library.setAgentOpen).not.toHaveBeenCalled();

    const compile = begin('compile', `${ROOT}:claude-acp`);
    workRuns.openTurnDoor({ turnId: compile, kind: 'conversation' });
    await waitFor(() => expect(library.setAgentOpen).toHaveBeenCalledWith(true));
    expect(workRuns.read().turnDoor).toBeNull();
  });

  it('reads its own ended turns on arrival and leaves an ended Unknowns turn unread', () => {
    const answer = begin('answer', `unknowns:${ROOT}:claude-acp`);
    const compile = begin('compile', `${ROOT}:claude-acp`);
    end(answer);
    end(compile);
    expect(turnOf(answer)?.unseen).toBe(true);
    mountLibraryDoors();
    expect(turnOf(compile)?.unseen).toBe(false);
    expect(turnOf(answer)?.unseen).toBe(true);
  });

  it('does not open its dock for a running Unknowns turn it finds on arrival', () => {
    const settle = begin('settle', `unknowns:${ROOT}:claude-acp`);
    const library = mountLibraryDoors(turnOf(settle));
    expect(library.setAgentOpen).not.toHaveBeenCalled();
  });
});
