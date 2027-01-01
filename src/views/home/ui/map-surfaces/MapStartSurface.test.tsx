import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { AGENTS_PAGE_SELECTION_KEY } from '@/shared/lib/agent-chat/agents-page-selection';
import { noteCodeFolder } from '@/shared/lib/vault-folder/project-vault-dir';
import { readArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

import en from '../../../../../messages/en.json';
import { MapStartSurface } from './MapStartSurface';

/** The start page with nothing on this computer that answers yet: where its press to set an agent up leads. */

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));
vi.mock('../../model/use-organization-offer', () => ({ useOrganizationOffer: () => null }));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', () => ({ readProjectOutline: async () => ({ folders: [] }) }));
beforeEach(() => navigate.mockReset());

const openDock = vi.fn();
function startPage({ answering, open }: { answering: 'anthropic' | null; open: boolean }) {
  openDock.mockReset();
  const props = {
    vault: { manifest: null, handle: { name: 'shop' } }, placeRoot: '/work/shop/atlas', firstMapRun: null, agentOpeningRequest: null,
    agentRuntime: null, agentRuntimesPending: false, inAppTurnRunning: false, onCreateByHand: () => undefined, onChooseFolder: () => undefined,
    orchestration: { analyzePrompt: 'Build', agentChatUsesRuntime: true, sendAnalyzeToAgent: () => undefined, openVaultAgent: openDock, agentDockOpen: open, hasEntered: open, directProvider: answering },
  } as unknown as ComponentProps<typeof MapStartSurface>;
  render(<IntlProvider locale="en" messages={en}><MapStartSurface {...props} /></IntlProvider>);
}

it('opens the dock, which offers the agents', () => {
  startPage({ answering: null, open: false });
  fireEvent.click(screen.getByTestId('map-start-set-up'));
  expect(openDock).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
});

it.each([true, false])('with a key answering in the dock (open: %s), sets Claude up on Agents, never in that chat', (open) => {
  startPage({ answering: 'anthropic', open });
  expect(screen.getByTestId('map-start')).toHaveAttribute('data-stage', 'no-agent');
  fireEvent.click(screen.getByTestId('map-start-set-up'));
  expect(navigate).toHaveBeenCalledExactlyOnceWith(AGENTS_CHAT_ADDRESS);
  expect(readArrivalMemory(AGENTS_PAGE_SELECTION_KEY)).toBe('claude-acp');
  expect(openDock).not.toHaveBeenCalled();
});

it.each([{ taken: false, asks: 1, sends: 0 }, { taken: true, asks: 0, sends: 1 }])('code opened itself gets its map beside it after the question, or in it where atlas holds other files (taken: $taken)', ({ taken, asks, sends }) => {
  noteCodeFolder('/work/shop', taken ? 'inside' : 'beside');
  const [askForMapIn, sendAnalyzeToAgent] = [vi.fn(), vi.fn()];
  const props = {
    vault: { manifest: null, handle: { name: 'shop' }, askForMapIn }, placeRoot: '/work/shop', firstMapRun: null, agentOpeningRequest: null,
    agentRuntime: { id: 'claude-acp', label: 'Claude Code' }, agentRuntimesPending: false, inAppTurnRunning: false, onCreateByHand: () => undefined, onChooseFolder: () => undefined,
    orchestration: { analyzePrompt: 'Build', agentChatUsesRuntime: true, sendAnalyzeToAgent, openVaultAgent: openDock, agentDockOpen: false, hasEntered: false, directProvider: null },
  } as unknown as ComponentProps<typeof MapStartSurface>;
  render(<IntlProvider locale="en" messages={en}><MapStartSurface {...props} /></IntlProvider>);
  expect(screen.getByTestId('map-start').textContent?.includes('atlas/')).toBe(!taken);
  fireEvent.click(screen.getByTestId('map-start-build'));
  expect(askForMapIn).toHaveBeenCalledTimes(asks);
  expect(sendAnalyzeToAgent).toHaveBeenCalledTimes(sends);

  cleanup();
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const withoutAgent = { ...props, orchestration: { ...props.orchestration, agentChatUsesRuntime: false } };
  render(<IntlProvider locale="en" messages={en}><MapStartSurface {...withoutAgent} /></IntlProvider>);
  fireEvent.click(screen.getByTestId('map-start-copy'));
  expect([askForMapIn.mock.calls.length, writeText.mock.calls.length], 'the copied words name the folder, so it is asked about first').toEqual([asks * 2, sends]);
  Reflect.deleteProperty(navigator, 'clipboard');
});
