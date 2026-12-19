import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import { VaultSwitchChip } from '@/features/vault-switch';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import type { LibrarySelection } from '../library-selection';
import { useLibraryFocus } from './use-library-focus';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});

type FocusOptions = Parameters<typeof useLibraryFocus>[0];

function Reader() {
  const [selected, setSelected] = useState<LibrarySelection>({ kind: 'wiki', slug: 'wiki/returns' } as LibrarySelection);
  const { readerRef } = useLibraryFocus({
    selected, setSelected, homeSurface: null, answerComparisonOpen: false, skipReaderFocusRef: { current: false },
    placeSwitchFocusRef: { current: null }, indexSegment: 'wiki', sources: { findOpen: false },
    workActivity: { localReviewVisible: false },
  } as unknown as FocusOptions);
  return <div ref={readerRef} tabIndex={-1} data-testid="reader">{selected === null ? 'home' : 'page'}</div>;
}

const vault = {
  example: false, status: 'loaded', handle: { kind: 'directory', name: 'shop' }, manifest: { docs: [] }, recentVaults: [],
  open: vi.fn(), openRecent: vi.fn(), forgetRecent: vi.fn(),
} as unknown as FixedVault;

const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

afterEach(() => vi.unstubAllGlobals());

it('keeps the open page when Escape closes the folder switcher over it, and closes the page on the next press', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  render(
    <FixedLocalVault vault={vault}>
      <IntlProvider locale="en" messages={enMessages}>
        <VaultSwitchChip place="bar" />
        <Reader />
      </IntlProvider>
    </FixedLocalVault>,
  );
  const chip = screen.getByTestId('vault-switch-chip');
  act(() => fireEvent.click(chip));
  expect(chip).toHaveAttribute('aria-expanded', 'true');

  pressEscape();
  expect(chip).toHaveAttribute('aria-expanded', 'false');
  expect(chip).toHaveFocus();
  expect(screen.getByTestId('reader')).toHaveTextContent('page');

  pressEscape();
  expect(screen.getByTestId('reader')).toHaveTextContent('home');
});
