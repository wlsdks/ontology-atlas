import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';

import type { AcpChatPanelBodyProps } from './AcpChatPanelBody';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => true, Channel: class {} }));
vi.mock('./AcpChatPanelBody', () => ({ AcpChatPanelBody: () => <p>held by the page</p>, HeldChatPanelBody: () => <p>held by the app</p> }));

/** One answer of the app holds for a page, so each test loads the page anew. */
async function draw(props: Pick<AcpChatPanelBodyProps, 'runtimeId' | 'mapsTheRest' | 'autoDecide' | 'fixId'>) {
  const { PanelBody, usePanelBody } = await import('./panel-body');
  const Panel = () => {
    const load = usePanelBody(true);
    return load && <PanelBody load={load} runtimeLabel="An agent" vaultRoot="/work" mcpServers={[]} resumeLatest={false} {...props} />;
  };
  render(<Panel />);
}

beforeEach(() => {
  vi.resetModules();
  native.invoke.mockReset().mockImplementation(invokeOf({ agent_programs_in_app: () => ({ programs: ['claude-acp'] }) }));
});
afterEach(cleanup);

it('gives the map a conversation of the app for the programs the app holds', async () => {
  await draw({ runtimeId: 'claude-acp', mapsTheRest: true });
  expect(await screen.findByText('held by the app')).toBeTruthy();
});

it('leaves another program, and every other screen, with the page', async () => {
  await draw({ runtimeId: 'codex-acp', mapsTheRest: true });
  expect(await screen.findByText('held by the page')).toBeTruthy();
  cleanup();
  await draw({ runtimeId: 'claude-acp' });
  expect(await screen.findByText('held by the page')).toBeTruthy();
});

it('leaves a conversation that a screen has rules over with the page', async () => {
  await draw({ runtimeId: 'claude-acp', mapsTheRest: true, autoDecide: () => null });
  expect(await screen.findByText('held by the page')).toBeTruthy();
  cleanup();
  await draw({ runtimeId: 'claude-acp', mapsTheRest: true, fixId: 'fix-1' });
  expect(await screen.findByText('held by the page')).toBeTruthy();
  expect(native.invoke, 'a panel the page always holds waits for no answer of the app').not.toHaveBeenCalled();
});

it('leaves the map with the page where the app does not say', async () => {
  native.invoke.mockRejectedValue(new Error('no such command'));
  await draw({ runtimeId: 'claude-acp', mapsTheRest: true });
  expect(await screen.findByText('held by the page')).toBeTruthy();
});
