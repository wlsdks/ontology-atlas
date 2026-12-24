import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { WorkshopPreviewStage } from './WorkshopPreviewStage';

vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ handle: null }),
  useOpenFolderManifest: () => ({ docs: [] }),
}));
vi.mock('@/features/project-source-binding', () => ({
  projectSlugsOfDocs: () => [],
  useCodeFolderOffer: () => ({ offer: null, loading: false }),
}));
vi.mock('@/features/vault-ontology', () => ({ useOntologyInsight: () => ({ insight: null }) }));

const mount = (newerGrants: boolean) => render(
  <IntlProvider locale="en" messages={en}>
    <WorkshopPreviewStage goneProject={null} ungrantedRoot="/work/shop" newerGrants={newerGrants} onChoose={() => {}} onChooseOther={() => {}} onConnected={() => {}} />
  </IntlProvider>,
);

it('promises one choice only where the choice is kept', () => {
  const { unmount } = mount(false);
  expect(screen.getByTestId('work-status-stage')).toHaveTextContent('Choose shop once on this computer');
  unmount();
  mount(true);
  expect(screen.getByTestId('work-status-stage')).toHaveTextContent('Choose shop to read it until you quit Atlas.');
  expect(screen.getByTestId('work-status-stage')).not.toHaveTextContent('once on this computer');
});
