import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import { invokeOf, type OperationFakes } from '../../../../tests/helpers/fake-operations';
import { sessionListRead } from '../../../shared/lib/preferences/work-status-preferences';
import type { Readiness } from '../contract';
import { feature } from '../feature';
import { finishedAfter } from '../model/attention-switches';
import { AttentionSettings } from './AttentionSettings';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => tauri);

function desktop(readiness: Readiness, notify: OperationFakes['attention_notify'] = () => null) {
  tauri.isTauri.mockReturnValue(true);
  tauri.invoke.mockImplementation(invokeOf({
    attention_readiness: () => readiness,
    attention_notify: notify,
    attention_request: () => null,
  }));
}

function renderSettings() {
  return render(
    <IntlProvider locale="en" messages={en}>
      <AttentionSettings />
    </IntlProvider>,
  );
}

const row = (id: string) => screen.getByTestId(`app-settings-${id}`);

afterEach(() => {
  tauri.invoke.mockReset();
  tauri.isTauri.mockReset();
  window.localStorage.clear();
});

describe('AttentionSettings', () => {
  it('starts with every moment and delivery on, and with no sound', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    for (const id of ['agentAttention.waiting', 'agentAttention.finished', 'agentAttention.failed', 'agentAttention.system', 'agentAttention.moru', 'agentAttention.moruNews', 'agentAttention.moruShows', 'agentAttention.dock']) {
      expect(within(row(id)).getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    }
    expect(within(row('agentAttention.sound')).getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    expect(await within(row('agentAttention.system')).findByText('A banner names only the agent and the folder.')).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-agent-attention-reset')).toBeNull();
  });

  it('turning system notifications on stores the choice and sends nothing', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    window.localStorage.setItem('atlas.feature.agentAttention.systemNotification', 'off');
    renderSettings();
    fireEvent.click(within(row('agentAttention.system')).getByRole('radio', { name: 'On' }));
    expect(window.localStorage.getItem('atlas.feature.agentAttention.systemNotification')).toBe('on');
    await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledWith('attention_readiness', {}));
    expect(tauri.invoke.mock.calls.map(([command]) => command)).toEqual(['attention_readiness']);
  });

  it('offers a length for finished work, says whom it adds on a Mac, and goes with the switch above it', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    const length = () => row('agentAttention.finishedAfter');
    expect(within(length()).getByText(/^Work started in Atlas is told of however short/)).toBeInTheDocument();
    act(() => finishedAfter.write(5));
    expect(within(length()).getByText(/^Also tells of Claude Code outside Atlas/)).toBeInTheDocument();
    act(() => sessionListRead.write(false));
    expect(within(length()).getByText(/Session status is off/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('app-settings-agent-attention-reset'));
    expect(finishedAfter.read()).toBe(0);
    fireEvent.click(within(row('agentAttention.finished')).getByRole('radio', { name: 'Off' }));
    expect(screen.queryByTestId('app-settings-agentAttention.finishedAfter')).toBeNull();
  });

  it('promises no terminal sessions where no menu bar item reads them', async () => {
    desktop({ platform: 'windows', notifications: 'available' });
    renderSettings();
    expect(await within(row('agentAttention.finishedAfter')).findByText('Work that ends sooner ends without a notice.')).toBeInTheDocument();
  });

  it('has Moru over the taskbar on Windows, without the news and the shows that the menu bar alone has', async () => {
    desktop({ platform: 'windows', notifications: 'available' });
    renderSettings();
    expect(await screen.findByText('Moru from the taskbar')).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-agentAttention.moruNews')).toBeNull();
    expect(screen.queryByTestId('app-settings-agentAttention.moruShows')).toBeNull();
  });

  it('says when this copy of Atlas cannot send system notifications, and names the taskbar on Windows', async () => {
    desktop({ platform: 'windows', notifications: 'unavailable' });
    renderSettings();
    expect(await within(row('agentAttention.system')).findByText(/cannot send system notifications/)).toBeInTheDocument();
    expect(within(row('agentAttention.dock')).getByText('Taskbar flash')).toBeInTheDocument();
  });

  it('words a sent test for Windows where to allow Atlas', async () => {
    desktop({ platform: 'windows', notifications: 'available' });
    renderSettings();
    await within(row('agentAttention.dock')).findByText('Taskbar flash');
    fireEvent.click(screen.getByTestId('app-settings-agentAttention.test-send'));
    await vi.waitFor(() => expect(screen.getByTestId('app-settings-agentAttention.test-status')).toHaveTextContent(
      'Sent. If no banner appeared, allow Atlas in Settings › System › Notifications.',
    ));
  });

  it('sends a test and states the result in the row', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    fireEvent.click(screen.getByTestId('app-settings-agentAttention.test-send'));
    await vi.waitFor(() => expect(screen.getByTestId('app-settings-agentAttention.test-status')).toHaveTextContent(/^Sent\./));
    expect(tauri.invoke).toHaveBeenCalledWith('attention_notify', {
      title: 'Atlas can reach you',
      body: 'This is how Atlas tells you an agent needs you.',
      sounds: false,
    });
    expect(tauri.invoke).toHaveBeenCalledWith('attention_request', expect.anything());
  });

  it('has the test sound as every notice will, and offers no sound without a banner', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    fireEvent.click(within(row('agentAttention.sound')).getByRole('radio', { name: 'On' }));
    fireEvent.click(screen.getByTestId('app-settings-agentAttention.test-send'));
    await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledWith('attention_notify', expect.objectContaining({ sounds: true })));
    fireEvent.click(within(row('agentAttention.system')).getByRole('radio', { name: 'Off' }));
    expect(screen.queryByTestId('app-settings-agentAttention.sound')).toBeNull();
  });

  it('sends no banner when this copy of Atlas cannot, and still asks for the icon', async () => {
    desktop({ platform: 'windows', notifications: 'unavailable' });
    renderSettings();
    await within(row('agentAttention.system')).findByText(/cannot send system notifications/);
    fireEvent.click(screen.getByTestId('app-settings-agentAttention.test-send'));
    await vi.waitFor(() => expect(screen.getByTestId('app-settings-agentAttention.test-status')).not.toBeEmptyDOMElement());
    const commands = tauri.invoke.mock.calls.map(([command]) => command);
    expect(commands).toContain('attention_request');
    expect(commands).not.toContain('attention_notify');
  });

  it('reports a refused test without throwing', async () => {
    desktop({ platform: 'macos', notifications: 'available' }, () => ({
      refused: { code: 'attention-refused', class: 'outside', retry: { kind: 'never' } },
    }));
    renderSettings();
    fireEvent.click(screen.getByTestId('app-settings-agentAttention.test-send'));
    await vi.waitFor(() => expect(screen.getByTestId('app-settings-agentAttention.test-status')).toHaveTextContent(/did not accept it/));
  });

  it('offers a reset once a choice differs from its default', () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    fireEvent.click(within(row('agentAttention.finished')).getByRole('radio', { name: 'Off' }));
    expect(window.localStorage.getItem('atlas.feature.agentAttention.finished')).toBe('off');
    fireEvent.click(screen.getByTestId('app-settings-agent-attention-reset'));
    expect(within(row('agentAttention.finished')).getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByTestId('app-settings-agent-attention-reset')).toBeNull();
  });

  it('marks a changed row and puts its default back from the row itself', () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    const failed = within(row('agentAttention.failed'));
    expect(failed.queryByText('Changed')).toBeNull();
    fireEvent.click(failed.getByRole('radio', { name: 'Off' }));
    expect(failed.getByText('Changed')).toBeInTheDocument();
    fireEvent.click(failed.getByTestId('app-settings-reset-agentAttention.failed'));
    expect(failed.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem('atlas.feature.agentAttention.failed')).toBeNull();
    expect(failed.getByRole('radio', { name: 'On' })).toHaveFocus();
  });

  it('explains in a browser that only the installed app can reach the person', async () => {
    tauri.isTauri.mockReturnValue(false);
    renderSettings();
    expect(await within(row('agentAttention.test')).findByText(/Only the installed app/)).toBeInTheDocument();
    expect(screen.getByTestId('app-settings-agentAttention.test-send')).toHaveAttribute('aria-disabled', 'true');
  });

  it('draws every row the settings search opens onto, in its order', () => {
    desktop({ platform: 'macos', notifications: 'available' });
    const { container } = renderSettings();
    const drawn = [...container.querySelectorAll('[data-setting-id]')].map((element) => element.getAttribute('data-setting-id'));
    expect(drawn).toEqual(feature.settings?.rows.map(({ id }) => id));
  });

  it.each([
    ['en', en, 'dock', ['agentAttention.system', 'agentAttention.dock', 'agentAttention.test']],
    ['ja', ja, 'ドック', ['agentAttention.system', 'agentAttention.dock']],
    ['en', en, 'waiting', ['agentAttention.waiting', 'agentAttention.finished', 'agentAttention.failed']],
  ] as const)('gives the search in %s the word a person types', (locale, messages, word, expected) => {
    const t = createTranslator({ locale, messages });
    const words = (key: string | undefined) => (key ? t(key as Parameters<typeof t>[0]).toLowerCase() : '');
    const found = feature.settings?.rows.filter(({ labelKey, keywordsKey }) => `${words(labelKey)} ${words(keywordsKey)}`.includes(word));
    expect(found?.map(({ id }) => id)).toEqual(expect.arrayContaining([...expected]));
  });
});
