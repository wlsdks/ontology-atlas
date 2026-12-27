import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it } from 'vitest';

import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import enMessages from '../../../../../messages/en.json';
import { AskBeforeEveryWriteSettings } from './AskBeforeEveryWriteSettings';

function mount() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <AskBeforeEveryWriteSettings />
    </IntlProvider>,
  );
}

describe('asking before every agent write is a setting', () => {
  beforeEach(() => window.localStorage.clear());

  it('starts off, so an agent asks as its own settings say, and turning it on is what the write rules read', () => {
    mount();
    const row = screen.getByTestId('app-settings-ask-before-every-write');
    expect(readAskBeforeEveryWrite()).toBe(false);
    expect(row.textContent).toContain('ask as your own settings of each say');

    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    expect(readAskBeforeEveryWrite()).toBe(true);
    expect(row.textContent).toContain('Every agent write waits for your answer, except');
  });
});
