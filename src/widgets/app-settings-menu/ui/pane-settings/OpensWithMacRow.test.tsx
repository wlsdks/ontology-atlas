import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoginOpening } from '@/shared/contract/opens-with-mac';

import messages from '../../../../../messages/en.json';
import { invokeOf } from '../../../../../tests/helpers/fake-operations';
import { OpensWithMacRow } from './OpensWithMacRow';

const mac = { state: 'off' as LoginOpening, takes: true, turned: [] as boolean[] };
const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: () => true }));

vi.mock('@tauri-apps/api/core', () => tauri);

function turn(isOn: boolean): boolean {
  mac.turned.push(isOn);
  if (mac.takes && mac.state !== 'turned-off-in-settings') mac.state = isOn ? 'on' : 'off';
  return mac.takes;
}

const show = () => render(<IntlProvider locale="en" messages={messages}><OpensWithMacRow /></IntlProvider>);
const chosen = () => screen.getByRole('radio', { checked: true }).textContent;

describe('opening with the Mac', () => {
  beforeEach(() => {
    mac.state = 'off';
    mac.takes = true;
    mac.turned = [];
    tauri.invoke.mockReset().mockImplementation(invokeOf({ opens_with_mac: () => mac.state }, (_, input) => turn((input as { isOn: boolean }).isOn)));
  });

  it('shows what macOS has, turns it on, and follows a change made in System Settings', async () => {
    show();
    await screen.findByText('Open when you log in');
    expect(chosen()).toBe('Off');
    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    await waitFor(() => expect(chosen()).toBe('On'));
    expect(mac.turned).toEqual([true]);
    mac.state = 'turned-off-in-settings';
    fireEvent.focus(window);
    await screen.findByText(/turned off in System Settings/);
    expect(chosen()).toBe('Off');
  });

  it('says that macOS did not take a press', async () => {
    mac.takes = false;
    show();
    await screen.findByText('Open when you log in');
    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    await screen.findByText(/macOS did not take this/);
    expect(chosen()).toBe('Off');
    mac.takes = true;
    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    await waitFor(() => expect(chosen()).toBe('On'));
    expect(screen.queryByText(/macOS did not take this/)).toBeNull();
  });

  it('has no row where nothing opens with the computer', async () => {
    mac.state = 'not-here';
    show();
    await waitFor(() => expect(tauri.invoke).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Open when you log in')).toBeNull();
  });
});
