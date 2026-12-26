import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import { invokeOf } from '@/tests/helpers/fake-operations';

import enMessages from '../../../../../messages/en.json';
import { AskBeforeEveryWriteSettings } from './AskBeforeEveryWriteSettings';

vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ IS_CLAUDE_IN_TERMINAL: false }));
const told = vi.hoisted(() => [] as boolean[]);
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  invoke: (command: string, args: unknown) => TELL(command, args as never),
}));
const TELL = invokeOf({ agents_asking: ({ everyWrite }) => { told.push(everyWrite); return null; } });

function mount() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <AskBeforeEveryWriteSettings />
    </IntlProvider>,
  );
}

describe('asking before every agent write is a setting', () => {
  beforeEach(() => window.localStorage.clear());

  it('starts off, so agent writes apply without a card, and turning it on is what the write rules read', () => {
    mount();
    const row = screen.getByTestId('app-settings-ask-before-every-write');
    expect(readAskBeforeEveryWrite()).toBe(false);
    expect(row.textContent).toContain('without asking, and you can undo each change');

    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    expect(readAskBeforeEveryWrite()).toBe(true);
    expect(row.textContent).toContain('Every agent write waits for your answer, except');
  });

  it('tells the app too, which ends an agent that no chat holds any more', () => {
    mount();
    told.length = 0;
    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Off' }));
    expect(told).toEqual([true, false]);
  });
});
