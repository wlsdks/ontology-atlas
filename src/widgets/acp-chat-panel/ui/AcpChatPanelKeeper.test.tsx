import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { keptPanels } from '../model/kept-panels';
import type { AcpChatPanelProps } from './chat-panel/chat-panel-props';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

vi.mock('./AcpChatPanel', () => ({
  AcpChatPanelBody: () => <textarea data-testid="kept-composer" />,
}));

afterEach(cleanup);

describe('AcpChatPanelKeeper', () => {
  it('draws a new panel’s body within the turn its module arrives, so a dock can focus the composer at once', async () => {
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <AcpChatPanelKeeper />
      </IntlProvider>,
    );
    expect(screen.queryByTestId('kept-composer'), 'no panel, no body').toBeNull();

    act(() => {
      document.body.append(keptPanels.seat('library', {} as AcpChatPanelProps));
    });
    // Outside `act`, as in the app: React holds a suspended boundary's reveal for 300 ms, past the
    // frames a dock spends trying to focus the composer.
    await waitFor(() => expect(screen.getByTestId('kept-composer')).toBeInTheDocument(), { timeout: 150 });
  });
});
