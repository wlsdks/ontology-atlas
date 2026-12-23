import { render, screen } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { VaultManifest } from '@/entities/docs-vault';
import { ToastProvider } from '@/shared/ui';
import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const { DocsVaultAuditModal } = await import('./DocsVaultAuditModal');

function Checks() {
  const t = useTranslations('docsVault');
  const tSkillParity = useTranslations('skillParity');
  return <DocsVaultAuditModal open manifest={{ docs: [] } as unknown as VaultManifest} nodeCount={0} edgeCount={0} graphAddress={{ to: '/$locale/ontology/' }} problems={null} documentAddress={() => ({ to: '/$locale/docs/' })} onClose={() => undefined} t={t} tSkillParity={tSkillParity} />;
}

describe('Folder checks', () => {
  it.each([
    ['en', en, 'Open the map'],
    ['ko', ko, '지도 열기'],
    ['ja', ja, 'マップを開く'],
    ['zh', zh, '打开地图'],
  ] as const)('names the press that opens the map for what it does (%s)', (locale, messages, name) => {
    render(
      <IntlProvider locale={locale} messages={messages}>
        <ToastProvider><Checks /></ToastProvider>
      </IntlProvider>,
    );
    expect(screen.getByRole('link', { name }).getAttribute('href')).toContain('/topology/');
  });
});
