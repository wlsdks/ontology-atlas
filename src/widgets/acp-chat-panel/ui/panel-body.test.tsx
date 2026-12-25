import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import messages from '@/messages/en/acpChat.json';
import failures from '@/messages/en/failures.json';
import { invokeOf } from '@/tests/helpers/fake-operations';

import type { AcpChatPanelBodyProps } from './AcpChatPanelBody';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => true, Channel: class {} }));
vi.mock('./AcpChatPanelBody', async () => ({
  AcpChatPanelBody: () => <p>held by the page</p>,
  HeldChatPanelBody: () => <p>held by the app</p>,
  HolderUnknown: (await import('./chat-panel/HolderUnknown')).HolderUnknown,
}));

/** One answer of the app holds for a page, so each test loads the page anew. */
async function draw(props: Pick<AcpChatPanelBodyProps, 'runtimeId' | 'mapsTheRest' | 'autoDecide' | 'fixId'>) {
  const { PanelBody, usePanelBody } = await import('./panel-body');
  const Panel = () => {
    const load = usePanelBody(true);
    return load && <PanelBody load={load} runtimeLabel="An agent" vaultRoot="/work" mcpServers={[]} resumeLatest={false} {...props} />;
  };
  render(<IntlProvider locale="en" messages={{ acpChat: messages, failures }}><Panel /></IntlProvider>);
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

it('starts no chat of the map while the app does not say who holds it, and asks again on Try again', async () => {
  const answers = native.invoke.getMockImplementation()!;
  native.invoke.mockRejectedValue({ code: 'app-closing', class: 'not-now', retry: { kind: 'never' } });
  await draw({ runtimeId: 'claude-acp', mapsTheRest: true });
  const again = await screen.findByRole('button', { name: messages.trouble.retry });
  expect(screen.queryByText('held by the page'), 'a second agent beside one the app still holds').toBeNull();
  expect(screen.getByRole('alert').textContent).toContain(failures['app-closing']);
  native.invoke.mockImplementation(answers);
  fireEvent.click(again);
  expect(await screen.findByText('held by the app')).toBeTruthy();
});
