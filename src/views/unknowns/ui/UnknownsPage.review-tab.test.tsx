import { openChanges, VAULT_ROOT } from '@/tests/helpers/change-briefing-page-harness';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ComponentProps } from 'react';

import type { AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { isTurnActive, workCardHoldsSeat, workRuns } from '@/features/work-run';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import type { UnknownsAgentDock } from './UnknownsAgentDock';

/*
 * Review's Unverified tab during a settle turn, switched away and back: the real page under the real
 * Review page and work-run store. The agent is a stand-in that starts the turn the moment a request
 * reaches its dock and ends it when the spec says, which is what the dock reports.
 */
const world = vi.hoisted(() => ({ finish: null as null | ((completion: AcpTurnCompletion) => Promise<void> | void) }));

vi.mock('@/widgets/acp-chat-panel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/widgets/acp-chat-panel')>()),
  useVaultAgentRuntime: () => ({ route: 'agent', runtime: { id: 'claude', label: 'Claude' }, runtimes: [], setRuntimeId: () => {}, mcpServers: [] }),
}));

vi.mock('./UnknownsAgentDock', async () => {
  const { useEffect } = await import('react');
  function StandInDock({ open, openingRequest, onTurnStarted, vaultRoot, runtime }: ComponentProps<typeof UnknownsAgentDock>) {
    const nonce = openingRequest?.nonce ?? null;
    useEffect(() => {
      if (!openingRequest) return;
      const start: AcpTurnStart = { runtimeId: runtime.id, sessionId: 's', vaultRoot, userEventId: 'u', text: openingRequest.text, startedAt: '' };
      world.finish = onTurnStarted?.(start) ?? null;
      // One turn per request: the nonce names it.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nonce]);
    return <aside data-testid="dock-stand-in" hidden={!open} />;
  }
  return { UnknownsAgentDock: StandInDock };
});

const { UnknownsPage } = await import('./UnknownsPage');

const ROWS: RecordedUnknown[] = [
  { slug: 'capabilities/checkout', line: 12, statement: 'Whether a refund reissues the invoice was not checked.', state: 'unread', paths: [] },
  { slug: 'capabilities/checkout', line: 13, statement: 'Whether a partial refund keeps the discount was not checked.', state: 'unread', paths: [] },
];
const OWNER = `unknowns:${VAULT_ROOT}:claude`;
const empty = { sourceRoot: '', snapshot: '', head: '', line: null, base: null, tip: null, commits: [], netPaths: null, limit: 2000, partialReasons: [] };

async function openReviewOnUnverified() {
  await openChanges({
    unverified: { count: ROWS.length, render: (frame) => <UnknownsPage frame={frame} /> },
    wrap: (invoke) => async (command, args) => {
      if (command === 'recorded_unknowns') return { rows: ROWS, documentsRead: 1, documentsUnreadable: 0 };
      if (command.startsWith('git_change_')) return { ...empty, status: 'no-source', tags: [], unreadableNames: 0, walkStep: 0, walkLimit: 0 };
      if (command === 'git_enclosing_repository') return { root: null, untrackedProject: null };
      return invoke(command, args);
    },
  });
  fireEvent.click(await screen.findByTestId('changes-tab-unverified'));
  await screen.findByTestId('unknowns-lead');
}

const turn = () => [...workRuns.read().runs.values()].find((entry) => entry.kind === 'turn')?.run ?? null;

afterEach(() => {
  workRuns.reset();
  world.finish = null;
});

describe('a settle turn while the person moves between Review tabs', () => {
  it('keeps the turn running behind To review, hands its card the notice seat there, and shows its result back on Unverified', async () => {
    await openReviewOnUnverified();
    fireEvent.click(screen.getAllByTestId('unknowns-settle')[0]!);
    await screen.findByTestId('unknowns-stop');
    expect(turn()?.owner).toBe(OWNER);
    // The dock is in sight on Unverified: the turn's own screen is its stage, so no card.
    expect(workRuns.read().turnStage).toBe(OWNER);
    expect(workCardHoldsSeat(workRuns.read())).toBe(false);

    fireEvent.click(screen.getByTestId('changes-tab-recheck'));
    expect(screen.getByTestId('unknowns')).not.toBeVisible();
    expect(workRuns.read().turnStage).toBeNull();
    expect(workCardHoldsSeat(workRuns.read())).toBe(true);
    expect(isTurnActive(turn()!)).toBe(true);

    fireEvent.click(screen.getByTestId('changes-tab-unverified'));
    expect(screen.getByTestId('unknowns')).toBeVisible();
    expect(screen.getByTestId('unknowns-stop')).toBeVisible();
    expect(workRuns.read().turnStage).toBe(OWNER);

    // Ended behind another tab: unseen there, so the card stays for the person.
    fireEvent.click(screen.getByTestId('changes-tab-recheck'));
    await act(async () => {
      await world.finish!({ runtimeId: 'claude', sessionId: 's', vaultRoot: VAULT_ROOT, userEventId: 'u', text: '', startedAt: '', endedAt: '', outcome: 'completed', stopReason: null, events: [] });
    });
    expect(isTurnActive(turn()!)).toBe(false);
    expect(turn()).toMatchObject({ card: 'open', unseen: true });

    fireEvent.click(screen.getByTestId('changes-tab-unverified'));
    expect(await screen.findByTestId('unknowns-after-turn')).toBeVisible();
    expect(turn()?.unseen).toBe(false);
  });
});
