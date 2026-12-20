import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import { countedFolder } from '@/tests/helpers/ontology-through-rust';
import { VaultShapeSettings } from './VaultShapeSettings';

const state = vi.hoisted(() => ({
  status: 'loaded' as string,
  folder: null as object | null,
  scaffold: vi.fn(async () => ({ created: 1, skipped: 0 })),
}));

vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({ status: state.status, manifest: state.folder, scaffoldOntology: state.scaffold });
  return {
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => ({ show: vi.fn() }) }));

function mount() {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <VaultShapeSettings />
    </IntlProvider>,
  );
}

describe('VaultShapeSettings', () => {
  it('never offers a map to an organization folder, and asks for its wiki as an organization folder', async () => {
    state.scaffold.mockClear();
    state.folder = await countedFolder({ slug: 'organization/roles/claims-lead', frontmatter: { type: 'role' } });
    mount();
    expect(screen.queryByTestId('app-settings-shape-start-map')).not.toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-shape-map')).not.toBeInTheDocument();
    screen.getByTestId('app-settings-shape-start-wiki').click();
    await vi.waitFor(() => expect(state.scaffold).toHaveBeenCalledWith('ko', { map: false, wiki: true, organization: true }));
  });

  it('writes only the chosen part, in the screen language', async () => {
    state.folder = await countedFolder({ slug: 'project', frontmatter: { kind: 'project' } });
    mount();
    screen.getByTestId('app-settings-shape-start-wiki').click();
    await vi.waitFor(() => expect(state.scaffold).toHaveBeenCalledWith('ko', { map: false, wiki: true, organization: false }));
  });
});
