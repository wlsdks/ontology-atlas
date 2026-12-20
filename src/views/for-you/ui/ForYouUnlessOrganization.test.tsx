import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { ForYouUnlessOrganization } from './ForYouUnlessOrganization';

const mocks = vi.hoisted(() => ({ organization: false, shown: [] as string[] }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Navigate: ({ to }: { to: string }) => <p data-testid="navigated">{to}</p>,
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session')>()),
  useLocalVaultState: () => ({ manifest: { docs: [] } }),
}));
vi.mock('@/shared/lib/vault-folder/folder-contents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/folder-contents')>()),
  isOrganizationFolder: () => mocks.organization,
}));
vi.mock('@/shared/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/ui')>()),
  useToast: () => ({ show: (message: string) => mocks.shown.push(message) }),
}));

afterEach(() => {
  cleanup();
  mocks.shown = [];
});

function renderGate() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <ForYouUnlessOrganization>
        <p data-testid="for-you-page" />
      </ForYouUnlessOrganization>
    </IntlProvider>,
  );
}

describe('the For you address by folder shape', () => {
  it('opens Today in an organization folder and says why', () => {
    mocks.organization = true;
    renderGate();
    expect(screen.getByTestId('navigated')).toHaveTextContent('/$locale/today/');
    expect(screen.queryByTestId('for-you-page')).toBeNull();
    expect(mocks.shown).toEqual([enMessages.forYou.organizationRedirect]);
  });

  it('opens For you in a codebase folder without a word', () => {
    mocks.organization = false;
    renderGate();
    expect(screen.getByTestId('for-you-page')).toBeInTheDocument();
    expect(mocks.shown).toEqual([]);
  });
});
