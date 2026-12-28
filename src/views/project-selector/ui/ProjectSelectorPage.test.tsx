import { screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetGitAnswers } from '@/features/vault-ontology/model/git-answers';
import { NavRailShellProvider } from '@/widgets/app-nav-rail';
import { renderInAppRouter } from '@/tests/helpers/app-router';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { bridgeWithHistory } from '@/tests/helpers/made-up-git-history';
import { waitFor } from '@/tests/helpers/wait-for';
import enMessages from '../../../../messages/en.json';
import { ProjectSelectorPage } from './ProjectSelectorPage';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
  // The settings beside the page listen to the hand, and nothing comes from it here.
  Channel: class {},
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: () => '/vault',
}));

const DAY_MS = 24 * 60 * 60 * 1000;

describe('the day a project card shows', () => {
  let folder: HeldVaultThroughRust;
  const card = () => screen.getByTestId('project-selector-updated');
  const open = () => renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages}>
      <FixedLocalVault vault={folder.vault()}><NavRailShellProvider><ProjectSelectorPage /></NavRailShellProvider></FixedLocalVault>
    </IntlProvider>,
    { address: '/en/projects/' },
  );

  beforeEach(async () => {
    resetGitAnswers();
    folder = await heldVaultThroughRust({ 'project.md': '---\nkind: project\ntitle: Shop\n---\n' });
  });
  afterEach(() => resetGitAnswers());

  it('is the last commit of its document, as Documents says it, not the day the file was written', async () => {
    const committedAt = new Date(Date.now() - 5 * DAY_MS).toISOString();
    api.invoke.mockImplementation(bridgeWithHistory(folder, () => ({
      documents: { 'project.md': { exists: true, lastChangedAt: committedAt, lastCommit: 'a'.repeat(40) } },
    })));
    await open();
    await waitFor(() => expect(card()).toHaveTextContent('5d ago'));
  });

  it('is the newest change to anything the project holds, as its own page says it', async () => {
    folder = await heldVaultThroughRust({
      'project.md': '---\nkind: project\ntitle: Shop\ncontains: [domains/orders]\n---\n',
      'domains/orders.md': '---\nkind: domain\ntitle: Orders\ncapabilities: [capabilities/pay]\n---\n',
      'capabilities/pay.md': '---\nkind: capability\ntitle: Pay\n---\n',
    });
    const committed = (days: number) => ({ exists: true, lastChangedAt: new Date(Date.now() - days * DAY_MS).toISOString(), lastCommit: 'a'.repeat(40) });
    api.invoke.mockImplementation(bridgeWithHistory(folder, () => ({
      documents: { 'project.md': committed(40), 'domains/orders.md': committed(20), 'capabilities/pay.md': committed(3) },
    })));
    await open();
    await waitFor(() => expect(card()).toHaveTextContent('3d ago'));
  });

  it('is left out while Git is asked, and is the file’s day when Git cannot say', async () => {
    let refuse = (_: Error) => {};
    api.invoke.mockImplementation((command: string, args: unknown) => (command === 'open_vault_doc_dates'
      ? new Promise((_resolve, reject) => { refuse = reject; })
      : folder.invoke(command, args)));
    await open();
    expect(card()).toBeEmptyDOMElement();
    refuse(new Error('no Git here'));
    await waitFor(() => expect(card()).toHaveTextContent(/updated\s+\S/));
  });
});
