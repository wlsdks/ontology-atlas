import { render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DESTINATION_ADDRESS, DESTINATION_IDS, destinationsForVaultShape } from '@/shared/config/destinations';
import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import { OrganizationOnly, organizationScreenAt } from './OrganizationOnly';

const said = vi.hoisted(() => ({ pathname: '', reason: null as string | null }));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  Navigate: () => null,
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) => select({ location: { pathname: said.pathname } }),
}));
vi.mock('@/entities/vault-session', () => ({
  useDataSourceMode: () => 'local',
  useLocalVaultState: () => ({ handle: { name: 'shop' } }),
}));
vi.mock('@/views/organization', () => ({ useOrganizationFolderOpen: () => 'codebase' }));
vi.mock('@/views/terminal-state', () => ({ NotFoundScreen: () => null }));
vi.mock('@/shared/ui', async (original) => ({
  ...(await original<object>()),
  useToast: () => ({ show: (reason: string) => { said.reason = reason; } }),
}));

afterEach(() => {
  said.reason = null;
});

describe('organizationScreenAt', () => {
  it('names the organization screen an address opens', () => {
    expect(organizationScreenAt('/ko/measures/')).toBe('measures');
    expect(organizationScreenAt('/en/organization-map/')).toBe('organizationMap');
    expect(organizationScreenAt('/en/organization')).toBe('organization');
    expect(organizationScreenAt('/ja/today/')).toBe('today');
    expect(organizationScreenAt('/zh/teach/')).toBe('teach');
  });

  it('names nothing for a screen every folder has', () => {
    expect(organizationScreenAt('/en/topology/')).toBeNull();
    expect(organizationScreenAt('/en/')).toBeNull();
  });
});

describe('OrganizationOnly', () => {
  // Read from the registry, so a screen added there is covered here without a second list.
  const codebase = new Set(destinationsForVaultShape({ map: true, wiki: true, organization: false }));
  const organization = destinationsForVaultShape({ map: false, wiki: false, organization: true });
  const screens = DESTINATION_IDS.filter((id) => organization.has(id) && !codebase.has(id));

  it('names every organization screen in words, in every language, when a code folder opens there', () => {
    expect(screens).toContain('organizationMap');
    for (const [locale, messages] of Object.entries({ en, ko, ja, zh })) {
      for (const id of screens) {
        said.pathname = DESTINATION_ADDRESS[id].to!.replace('$locale', locale);
        const missing: string[] = [];
        render(
          <IntlProvider locale={locale} messages={messages} onError={(error) => missing.push(error.message)}>
            <OrganizationOnly>{null}</OrganizationOnly>
          </IntlProvider>,
        );
        expect(missing, `${locale} ${id}`).toEqual([]);
        expect(said.reason, `${locale} ${id}`).toContain('shop');
        expect(said.reason, `${locale} ${id}`).not.toContain('navRail.');
      }
    }
  });
});
