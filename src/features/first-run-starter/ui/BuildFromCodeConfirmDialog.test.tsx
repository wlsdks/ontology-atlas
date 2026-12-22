import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';

import { BuildFromCodeConfirmDialog } from './BuildFromCodeConfirmDialog';

import type { useBuildFromCode } from '../model/use-build-from-code';

function confirmFor(atlasTaken: boolean): ReturnType<typeof useBuildFromCode> {
  return {
    stage: 'confirm',
    location: { projectRoot: '/Users/dana/shop', vaultRoot: '/Users/dana/shop/atlas', displayPath: '/Users/dana/shop/atlas' },
    reusesExisting: false,
    pickedMapFolder: false,
    atlasTaken,
    errorText: null,
    chooseProject: vi.fn(async () => undefined),
    offerProject: vi.fn(async () => undefined),
    confirm: vi.fn(async () => undefined),
    reset: vi.fn(),
  };
}

function renderConfirm(atlasTaken: boolean, onOpenAsIs?: () => void) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <BuildFromCodeConfirmDialog build={confirmFor(atlasTaken)} onOpenAsIs={onOpenAsIs} />
    </IntlProvider>,
  );
}

describe('the confirm for a map beside the code', () => {
  it('lets a folder picked to open still open as it is', () => {
    renderConfirm(false, vi.fn());
    expect(screen.getByTestId('build-from-code-open-as-is')).toBeInTheDocument();
    expect(screen.getByTestId('build-from-code-go')).toBeInTheDocument();
  });

  it('neither asks nor offers to create when the atlas folder already holds other files', () => {
    renderConfirm(true, vi.fn());
    expect(screen.getByTestId('build-from-code-atlas-taken')).toBeInTheDocument();
    expect(screen.queryByText(koMessages.firstRunStarter.buildFromCodeWillCreate)).not.toBeInTheDocument();
    expect(screen.queryByTestId('build-from-code-go'), 'create would open a source folder as an empty map').not.toBeInTheDocument();
  });
});
