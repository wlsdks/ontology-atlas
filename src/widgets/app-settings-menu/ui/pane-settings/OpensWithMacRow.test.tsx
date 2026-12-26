import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../../messages/en.json';
import { OpensWithMacRow } from './OpensWithMacRow';

const mac = vi.hoisted(() => ({ state: 'off', asked: [] as unknown[] }));

vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({
  nativeInvoke: () => async (command: string, args: { isOn?: boolean }) => {
    mac.asked.push([command, args.isOn]);
    if (args.isOn !== undefined && mac.state !== 'turnedOffInSettings') mac.state = args.isOn ? 'on' : 'off';
    return mac.state;
  },
}));

const show = () => render(<IntlProvider locale="en" messages={messages}><OpensWithMacRow /></IntlProvider>);
const chosen = () => screen.getByRole('radio', { checked: true }).textContent;

describe('opening with the Mac', () => {
  beforeEach(() => {
    mac.state = 'off';
    mac.asked = [];
  });

  it('shows what macOS has, turns it on, and follows a change made in System Settings', async () => {
    show();
    await screen.findByText('Open when you log in');
    expect(chosen()).toBe('Off');
    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    await waitFor(() => expect(chosen()).toBe('On'));
    expect(mac.asked).toEqual([['opens_with_mac', undefined], ['opens_with_mac', true]]);
    mac.state = 'turnedOffInSettings';
    fireEvent.focus(window);
    await screen.findByText(/turned off in System Settings/);
    expect(chosen()).toBe('Off');
  });

  it('has no row where nothing opens with the computer', async () => {
    mac.state = 'notHere';
    show();
    await waitFor(() => expect(mac.asked).toHaveLength(1));
    expect(screen.queryByText('Open when you log in')).toBeNull();
  });
});
