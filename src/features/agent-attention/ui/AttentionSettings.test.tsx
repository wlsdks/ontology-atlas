import { fireEvent, render, screen, within } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import { feature } from '../feature';
import { AttentionSettings } from './AttentionSettings';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => tauri);

function desktop(readiness: { platform: string; notifications: string }, notify: () => unknown = () => null) {
  tauri.isTauri.mockReturnValue(true);
  tauri.invoke.mockImplementation((command: string) => {
    if (command === 'attention_readiness') return Promise.resolve(readiness);
    if (command === 'attention_notify') return Promise.resolve().then(notify);
    return Promise.resolve(null);
  });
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
  it('starts with every moment and delivery on, and says the system decides whether a banner shows', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    for (const id of ['attention-waiting', 'attention-finished', 'attention-failed', 'attention-system-notification', 'attention-dock']) {
      expect(within(row(id)).getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    }
    expect(await within(row('attention-system-notification')).findByText(/whether it shows, and its sound, follow your system's settings/)).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-agent-attention-reset')).toBeNull();
  });

  it('turning system notifications on stores the choice and sends nothing', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    window.localStorage.setItem('atlas.feature.agentAttention.systemNotification', 'off');
    renderSettings();
    fireEvent.click(within(row('attention-system-notification')).getByRole('radio', { name: 'On' }));
    expect(window.localStorage.getItem('atlas.feature.agentAttention.systemNotification')).toBe('on');
    await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledWith('attention_readiness'));
    expect(tauri.invoke.mock.calls.map(([command]) => command)).toEqual(['attention_readiness']);
  });

  it('says when this copy of Atlas cannot send system notifications, and names the taskbar on Windows', async () => {
    desktop({ platform: 'windows', notifications: 'unavailable' });
    renderSettings();
    expect(await within(row('attention-system-notification')).findByText(/cannot send system notifications/)).toBeInTheDocument();
    expect(within(row('attention-dock')).getByText('Taskbar flash')).toBeInTheDocument();
  });

  it('words a sent test for Windows where to allow Atlas', async () => {
    desktop({ platform: 'windows', notifications: 'available' });
    renderSettings();
    await within(row('attention-dock')).findByText('Taskbar flash');
    fireEvent.click(screen.getByTestId('app-settings-attention-test-send'));
    expect(await screen.findByTestId('app-settings-attention-test-status')).toHaveTextContent(
      'Sent. If no banner appeared, allow Atlas in Settings › System › Notifications.',
    );
  });

  it('sends a test and states the result in the row', async () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    fireEvent.click(screen.getByTestId('app-settings-attention-test-send'));
    expect(await screen.findByTestId('app-settings-attention-test-status')).toHaveTextContent(/^Sent\./);
    expect(tauri.invoke).toHaveBeenCalledWith('attention_notify', {
      title: 'Atlas can reach you',
      body: 'This is how Atlas tells you an agent needs you.',
    });
    expect(tauri.invoke).toHaveBeenCalledWith('attention_request', expect.anything());
  });

  it('sends no banner when this copy of Atlas cannot, and still asks for the icon', async () => {
    desktop({ platform: 'windows', notifications: 'unavailable' });
    renderSettings();
    await within(row('attention-system-notification')).findByText(/cannot send system notifications/);
    fireEvent.click(screen.getByTestId('app-settings-attention-test-send'));
    await vi.waitFor(() => expect(screen.getByTestId('app-settings-attention-test-status')).not.toBeEmptyDOMElement());
    const commands = tauri.invoke.mock.calls.map(([command]) => command);
    expect(commands).toContain('attention_request');
    expect(commands).not.toContain('attention_notify');
  });

  it('reports a refused test without throwing', async () => {
    desktop({ platform: 'macos', notifications: 'available' }, () => {
      throw new Error('plugin missing');
    });
    renderSettings();
    fireEvent.click(screen.getByTestId('app-settings-attention-test-send'));
    await vi.waitFor(() => expect(screen.getByTestId('app-settings-attention-test-status')).toHaveTextContent(/did not accept it/));
  });

  it('offers a reset once a choice differs from its default', () => {
    desktop({ platform: 'macos', notifications: 'available' });
    renderSettings();
    fireEvent.click(within(row('attention-finished')).getByRole('radio', { name: 'Off' }));
    expect(window.localStorage.getItem('atlas.feature.agentAttention.finished')).toBe('off');
    fireEvent.click(screen.getByTestId('app-settings-agent-attention-reset'));
    expect(within(row('attention-finished')).getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByTestId('app-settings-agent-attention-reset')).toBeNull();
  });

  it('explains in a browser that only the installed app can reach the person', async () => {
    tauri.isTauri.mockReturnValue(false);
    renderSettings();
    expect(await within(row('attention-test')).findByText(/Only the installed app/)).toBeInTheDocument();
    expect(screen.getByTestId('app-settings-attention-test-send')).toHaveAttribute('aria-disabled', 'true');
  });

  it('draws every row the settings search opens onto, in its order', () => {
    desktop({ platform: 'macos', notifications: 'available' });
    const { container } = renderSettings();
    const drawn = [...container.querySelectorAll('[data-setting-id]')].map((element) => element.getAttribute('data-setting-id'));
    expect(drawn).toEqual(feature.settings?.rows.map(({ id }) => id));
  });

  it.each([
    ['en', en, 'dock', ['attention-system-notification', 'attention-dock', 'attention-test']],
    ['ja', ja, 'ドック', ['attention-system-notification', 'attention-dock']],
    ['en', en, 'waiting', ['attention-waiting', 'attention-finished', 'attention-failed']],
  ] as const)('gives the search in %s the word a person types', (locale, messages, word, expected) => {
    const t = createTranslator({ locale, messages });
    const words = (key: string | undefined) => (key ? t(key as Parameters<typeof t>[0]).toLowerCase() : '');
    const found = feature.settings?.rows.filter(({ labelKey, keywordsKey }) => `${words(labelKey)} ${words(keywordsKey)}`.includes(word));
    expect(found?.map(({ id }) => id)).toEqual(expect.arrayContaining([...expected]));
  });
});
