import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import koMessages from '../../../../../messages/ko.json';
import type { ProblemCounts } from '@/shared/lib/open-vault/validation-protocol';
import type { FolderContents } from '@/shared/lib/open-vault/open-vault-protocol';
import { WorkspacePane } from './WorkspacePane';

const env = vi.hoisted(() => ({
  desktop: true,
  problems: null as ProblemCounts | null,
  push: vi.fn(),
  gitStatus: vi.fn(),
  roundsRead: vi.fn(),
  mapCheckRead: vi.fn(),
  listAutomations: vi.fn(),
  sourcesRead: vi.fn(),
  connectors: {
    status: 'ready' as string,
    connectors: [] as { id: string }[],
    unread: { count: 0, hasSecret: false },
    allowedHere: (connector: { id: string }) => connector.id === 'c1',
  },
}));
const toast = vi.hoisted(() => ({ show: vi.fn() }));
const vault = vi.hoisted(() => ({
  status: 'loaded' as string,
  handle: { name: 'atlas-vault' } as { name: string } | null,
  manifest: { docs: [] } as { docs: unknown[]; contents?: FolderContents },
  recentVaults: [] as { id: string; name: string; desktopRootPath?: string }[],
  errorCode: null as string | null,
  open: vi.fn(),
  openRecent: vi.fn(),
  forgetRecent: vi.fn(async () => {}),
  tellRemovals: vi.fn(async (): Promise<unknown> => ({ removals: [{ maps: [], pausedMaps: [], codeFolders: [], unchecked: false }], unlisted: 0, undoLeft: false })),
  requestPermission: vi.fn(),
  scaffoldOntology: vi.fn(),
}));

vi.mock('@/entities/vault-session', async () => ({
  ...(await vi.importActual<typeof import('@/entities/vault-session/model/local-vault/folders-not-forgotten')>('@/entities/vault-session/model/local-vault/folders-not-forgotten')),
  useLocalVault: () => vault,
  useLocalVaultState: () => vault,
  useLocalVaultActions: () => vault,
}));
vi.mock('@/features/vault-ontology', () => ({ useVaultProblemCounts: () => env.problems }));
vi.mock('@/features/mcp-connectors', () => ({ useVaultConnectors: () => env.connectors }));
vi.mock('@/features/ontology-blocks', () => ({ BlockImportModule: () => <p data-testid="block-import-module" /> }));
vi.mock('@/entities/library-round', () => ({
  createVaultFileRoundStore: () => ({ read: env.roundsRead }),
  createVaultFileMapCheckStore: () => ({ read: env.mapCheckRead }),
}));
vi.mock('@/shared/lib/automations/tauri-automations', () => ({ listAutomations: env.listAutomations }));
vi.mock('@/shared/lib/project-source/project-source-store', () => ({
  createVaultFileProjectSourceStore: () => ({ read: env.sourcesRead }),
}));
vi.mock('@/shared/lib/git/tauri-git', () => ({ gitStatus: env.gitStatus }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => ({
  openTauriVaultInFinder: vi.fn(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: () => (env.desktop ? '/Users/probe/atlas-vault' : null),
}));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: env.push }) };
});
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => toast }));

function withScope(messages: typeof enMessages, scope: string) {
  return {
    ...messages,
    nav: { ...messages.nav, settingsMenu: { ...messages.nav.settingsMenu, scope: { folder: scope } } },
  };
}

function mount(locale: 'en' | 'ko' = 'en', onClose = vi.fn()) {
  const messages =
    locale === 'en'
      ? withScope(enMessages, 'This folder')
      : withScope(koMessages as typeof enMessages, '이 폴더');
  render(
    <IntlProvider locale={locale} messages={messages}>
      <WorkspacePane mode="local" onClose={onClose} />
    </IntlProvider>,
  );
  return onClose;
}

beforeEach(() => {
  let clock = Date.parse('2026-10-02T00:00:00Z');
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
  env.desktop = true;
  env.problems = null;
  env.push.mockReset();
  env.connectors.status = 'ready';
  env.connectors.connectors = [{ id: 'c1' }, { id: 'c2' }];
  env.roundsRead.mockReset().mockResolvedValue({
    status: 'ok',
    state: { rounds: [{ enabled: true }, { enabled: false }, { enabled: true }] },
  });
  env.mapCheckRead.mockReset().mockResolvedValue({ status: 'missing', state: { rounds: [] } });
  env.listAutomations.mockReset().mockResolvedValue({ automations: [{}, {}], notListed: 1 });
  env.sourcesRead.mockReset().mockResolvedValue({ status: 'ok', bindings: [{}] });
  env.gitStatus.mockReset().mockResolvedValue({ initialized: true, branch: 'main', hasOrigin: true });
  vault.status = 'loaded';
  vault.handle = { name: 'atlas-vault' };
  vault.manifest = { docs: [] };
  vault.recentVaults = [];
  vault.forgetRecent.mockReset().mockResolvedValue(undefined);
});

describe('the Ontology folder pane', () => {
  it('offers to import a block into the open folder', () => {
    mount();
    expect(screen.getByTestId('block-import-module')).toBeInTheDocument();
  });

  it('forgets a recent folder only after the second press', async () => {
    vault.status = 'idle';
    vault.handle = null;
    vault.recentVaults = [{ id: '1', name: 'older' }];
    mount();
    const forget = screen.getByTestId('app-settings-recent-vault-forget');
    await act(async () => {
      fireEvent.click(forget);
    });
    expect(vault.forgetRecent).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(forget);
    });
    expect(vault.forgetRecent).toHaveBeenCalledWith(vault.recentVaults[0]);
  });

  it('says beforehand what else goes with the folder, as the app tells it', async () => {
    vault.status = 'idle';
    vault.handle = null;
    vault.recentVaults = [{ id: '1', name: 'shop' }];
    vault.tellRemovals.mockResolvedValueOnce({ removals: [{ maps: ['/work/shop/docs/ontology'], pausedMaps: [], codeFolders: [], unchecked: false }], unlisted: 0, undoLeft: false });
    mount();
    const sentence = /^shop\/docs\/ontology stays on the list, but no new agent chat starts there/;
    expect(screen.queryByText(sentence)).toBeNull();
    fireEvent.click(screen.getByTestId('app-settings-recent-vault-forget'));
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(vault.tellRemovals).toHaveBeenCalledWith([[vault.recentVaults[0]]]);
  });

  it('says so when a folder could not be taken off the list', async () => {
    vault.status = 'idle';
    vault.handle = null;
    vault.recentVaults = [{ id: '1', name: 'older' }];
    vault.forgetRecent.mockRejectedValueOnce(new Error('store locked'));
    mount();
    const forget = screen.getByTestId('app-settings-recent-vault-forget');
    await act(async () => {
      fireEvent.click(forget);
    });
    await act(async () => {
      fireEvent.click(forget);
    });
    expect(toast.show).toHaveBeenCalledWith('Could not remove older from the list. Try again.', 'warning');
  });

  it('counts the scheduled map check among the automations, alone or beside the others', async () => {
    env.mapCheckRead.mockResolvedValue({ status: 'ok', state: { rounds: [{ enabled: true }] } });
    env.roundsRead.mockResolvedValue({ status: 'missing', state: { rounds: [] } });
    mount();
    expect(await screen.findByText('1 automation')).toBeInTheDocument();
  });

  it('counts the automations an organization folder keeps, not the schedules of a code folder', async () => {
    vault.manifest = { docs: [], contents: { folderKind: 'fde', shape: { map: false, wiki: false, organization: true, organizationDocuments: true }, docCount: 1, conceptCount: 0, organizationDocumentCount: 1, taughtJobCount: 0, sourceCount: 0 } as FolderContents };
    mount();
    expect(await screen.findByText('3 automations')).toBeInTheDocument();
  });

  it('says it could not read the automations when the map check is the unreadable one', async () => {
    env.mapCheckRead.mockResolvedValue({ status: 'malformed', state: { rounds: [] } });
    mount();
    // The row says it is reading first.
    await waitFor(() => expect(screen.getByTestId('app-settings-folder-door-schedules')).toHaveTextContent(enMessages.settingsFolder.kept.readFailed));
  });

  it('counts an organization folder in its documents and sources, as the start screen does', async () => {
    vault.manifest = {
      docs: [],
      contents: {
        docCount: 65,
        conceptCount: 0,
        organizationDocumentCount: 58, taughtJobCount: 0, taughtJobNames: [],
        sourceCount: 5,
        folderKind: 'fde',
        shape: { map: false, wiki: false, organization: true, organizationDocuments: true, sources: false },
      },
    };
    env.connectors.connectors = [];
    mount();
    expect(screen.getByTestId('app-settings-workspace-folder')).toHaveTextContent('58 organization documents · 5 sources');
    expect(screen.getByTestId('app-settings-workspace-folder')).not.toHaveTextContent('65');
    // The row counts what was added for chats, never the folder's own server in `.mcp.json`.
    expect(screen.getByTestId('app-settings-folder-door-connectors')).toHaveTextContent(/added for chats in this app.*None added/);
  });
});
