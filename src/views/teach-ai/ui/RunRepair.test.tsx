import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import { ToastProvider } from '@/shared/ui';

import messages from '../../../../messages/ko.json';
import { RunRepair } from './RunRepair';

const signIn = vi.hoisted(() => vi.fn(async () => 'signedIn'));
vi.mock('@/features/acp-doctor', () => ({
  useAgentDoctor: () => ({ signIn, signingIn: false, cancelSignIn: vi.fn(), endingSignIn: false }),
}));

it('asks how to sign in before any browser opens, then goes on once', async () => {
  const goOn = vi.fn();
  render(
    <IntlProvider locale="ko" messages={messages}>
      <ToastProvider>
        <RunRepair repair={{ kind: 'signIn', runtimeId: 'claude-acp' }} onSignedIn={goOn}>again</RunRepair>
      </ToastProvider>
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('teach-sign-in'));
  expect(signIn).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(screen.getByTestId('sign-in-way-sso'));
  });
  expect(signIn).toHaveBeenCalledExactlyOnceWith('sso');
  expect(goOn).toHaveBeenCalledOnce();
});
