// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { workRuns, type TurnRunDoor } from '@/features/work-run';
import { keptPanels } from '@/widgets/agent-talk-panel/model/kept-panels';

import { libraryConversationKey } from '../../lib/turns/conversation-key';
import { useWorkRunDoors } from './use-work-run-doors';

const FOLDER = 'local:launch';
const ROOT = '/Users/probe/launch';

const begin = (door: TurnRunDoor, owner: string) => workRuns.beginTurn({
  folder: FOLDER, folderName: 'launch', owner, runtimeId: 'claude-acp', agent: 'Claude Agent', door, request: '', startedAt: 1_000, stop: null,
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
  renderHook(() => useWorkRunDoors({ hasFolder: true, workVaultScope: FOLDER, conversationRoot: ROOT, writingTurn, choose, setAgentOpen, setAgentRuntime }));
  return { setAgentOpen, setAgentRuntime, choose };
}

afterEach(() => {
  workRuns.reset();
  keptPanels.reset();
  vi.useRealTimers();
});

describe('a Library conversation left while its card waited', () => {
  const leaveWaiting = (waiting: boolean) => {
    vi.useFakeTimers();
    const key = libraryConversationKey(ROOT, 'claude-acp');
    keptPanels.seat(key, { runtimeId: 'claude-acp', runtimeLabel: 'Claude', vaultRoot: ROOT, resumeLatest: true, parksTurns: 'chosen' });
    keptPanels.busyReporter(key)(true, true, false, null, waiting);
    keptPanels.leave(key);
    vi.runAllTimers();
  };

  it('opens the dock with its tool when the Library opens, so its card shows', () => {
    leaveWaiting(true);
    const library = mountLibraryDoors();
    expect(library.setAgentRuntime).toHaveBeenCalledWith('claude-acp');
    expect(library.setAgentOpen).toHaveBeenCalledWith(true);
  });

  it('leaves the dock shut for a conversation kept for an answer that waits on nobody', () => {
    leaveWaiting(false);
    expect(mountLibraryDoors().setAgentOpen).not.toHaveBeenCalled();
  });
});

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
