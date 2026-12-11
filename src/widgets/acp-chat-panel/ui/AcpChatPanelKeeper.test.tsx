import { act, cleanup, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { Suspense } from 'react';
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
  it('draws a new panel’s body without suspending, so a dock can focus the composer at once', async () => {
    // React reveals a suspended boundary no sooner than 300 ms later, past the frames a dock spends
    // trying to focus the composer. Its clock is captured when react-dom loads, so the test watches
    // for the suspension itself instead of racing that delay.
    let suspended = false;
    const watch = new MutationObserver(() => {
      if (document.querySelector('[data-testid="keeper-suspended"]')) suspended = true;
    });
    watch.observe(document.body, { childList: true, subtree: true });
    try {
      render(
        <IntlProvider locale="en" messages={enMessages}>
          <Suspense fallback={<span data-testid="keeper-suspended" />}>
            <AcpChatPanelKeeper />
          </Suspense>
        </IntlProvider>,
      );
      expect(screen.queryByTestId('kept-composer'), 'no panel, no body').toBeNull();

      act(() => {
        document.body.append(keptPanels.seat('library', {} as AcpChatPanelProps));
      });
      // Outside `act`, as in the app: inside it React reveals a suspended boundary at once.
      await waitFor(() => expect(screen.getByTestId('kept-composer')).toBeInTheDocument());
      expect(suspended, 'the body arrived without a suspended reveal').toBe(false);
    } finally {
      watch.disconnect();
    }
  });
});
