import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';

import { BuildFromCodeConfirmDialog } from './BuildFromCodeConfirmDialog';

import type { useBuildFromCode } from '../model/use-build-from-code';

function confirmFor(atlasTaken: boolean): ReturnType<typeof useBuildFromCode> {
  return {
    stage: 'confirm',
    location: { projectRoot: '/Users/dana/shop', vaultRoot: '/Users/dana/shop/atlas', displayPath: '/Users/dana/shop/atlas' },
    picked: '/Users/dana/shop',
    reusesExisting: false,
    holdsConcepts: false,
    atlasTaken,
    errorText: null,
    chooseProject: vi.fn(async () => undefined),
    offerProject: vi.fn(async () => undefined),
    confirm: vi.fn(async () => undefined),
    openAsIs: vi.fn(async () => undefined),
    reset: vi.fn(),
  };
}

function renderConfirm(atlasTaken: boolean, offerOpenAsIs = false) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <BuildFromCodeConfirmDialog build={confirmFor(atlasTaken)} offerOpenAsIs={offerOpenAsIs} />
    </IntlProvider>,
  );
}

describe('the confirm for a map beside the code', () => {
  it('lets a folder picked to open still open as it is', () => {
    renderConfirm(false, true);
    expect(screen.getByTestId('build-from-code-open-as-is')).toBeInTheDocument();
    expect(screen.getByTestId('build-from-code-go')).toBeInTheDocument();
  });

  it('names both acts on the button only where an agent starts reading', () => {
    renderConfirm(false);
    expect(screen.getByTestId('build-from-code-go')).toHaveTextContent(koMessages.firstRunStarter.buildFromCodeCreateGo);
    cleanup();
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <BuildFromCodeConfirmDialog build={confirmFor(false)} agent={{ id: 'claude-code', label: 'Claude Code' }} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('build-from-code-go')).toHaveTextContent(koMessages.firstRunStarter.buildFromCodeCreateReadGo);
    expect(screen.getByTestId('build-from-code-agent-reads')).toHaveTextContent('Claude Code');
  });

  it('tells that the agent at work here stops, and only then', () => {
    renderConfirm(false);
    expect(screen.queryByTestId('build-from-code-ends-talk')).toBeNull();
    cleanup();
    render(<IntlProvider locale="ko" messages={koMessages}><BuildFromCodeConfirmDialog build={confirmFor(false)} endsTalk /></IntlProvider>);
    expect(screen.getByTestId('build-from-code-ends-talk')).toHaveTextContent('멈춰요');
  });

  it('neither asks nor offers to create when the atlas folder already holds other files', () => {
    renderConfirm(true);
    expect(screen.getByTestId('build-from-code-sentence')).toHaveTextContent(koMessages.firstRunStarter.buildFromCodeAtlasTaken);
    expect(screen.getByRole('heading')).toHaveTextContent(koMessages.firstRunStarter.buildFromCodeTakenTitle);
    expect(screen.getByTestId('build-from-code-open-as-is')).toHaveTextContent('shop');
    expect(screen.getByTestId('build-from-code-choose-another')).toHaveFocus();
    expect(screen.queryByTestId('build-from-code-go'), 'create would open a source folder as an empty map').not.toBeInTheDocument();
  });
});
