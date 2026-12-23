import { render, screen, within } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { docsVaultAddress, type VaultManifest } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { DocsVaultAuditModal } from './DocsVaultAuditModal';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const manifest: VaultManifest = {
  version: '1', generatedAt: '', docs: [], backlinkSources: {}, tags: {}, tree: { name: 'root', path: '', type: 'dir' },
};

function Check({ onClose }: { onClose: () => void }) {
  return (
    <DocsVaultAuditModal
      open
      manifest={manifest}
      nodeCount={0}
      edgeCount={0}
      graphAddress={DESTINATION_ADDRESS.map}
      problems={{ errors: 21, warnings: 0, documentsWithErrors: 21, withErrors: [{ slug: 'capabilities/pay' }] }}
      documentAddress={(slug) => docsVaultAddress({ slug })}
      onClose={onClose}
      t={useTranslations('docsVault')}
      tSkillParity={useTranslations('skillParity')}
    />
  );
}

it('names the files the app could not read whole and says when more are left', () => {
  render(<IntlProvider locale="en" messages={enMessages}><Check onClose={vi.fn()} /></IntlProvider>);
  const problems = within(screen.getByTestId('docs-audit-problems'));
  expect(problems.getByRole('link', { name: 'capabilities/pay.md' })).toHaveAttribute('href', expect.stringContaining('capabilities'));
  expect(problems.getByText('Showing 1 of 21')).toBeInTheDocument();
});
