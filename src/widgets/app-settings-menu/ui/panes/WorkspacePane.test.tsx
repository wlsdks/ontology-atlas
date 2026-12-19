import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import koMessages from '../../../../../messages/ko.json';
import { WORKSPACE_CATALOG } from '../../model/catalog/workspace';
import type { ProblemCounts } from '@/shared/lib/open-vault/validation-protocol';
import { WorkspacePane } from './WorkspacePane';

const env = vi.hoisted(() => ({
  desktop: true,
  problems: null as ProblemCounts | null,
  push: vi.fn(),
  gitStatus: vi.fn(),
  roundsRead: vi.fn(),
  sourcesRead: vi.fn(),
  connectors: {
    status: 'ready' as string,
    connectors: [] as { id: string }[],
    allowedHere: (connector: { id: string }) => connector.id === 'c1',
  },
}));
const vault = vi.hoisted(() => ({
  status: 'loaded' as string,
  handle: { name: 'atlas-vault' } as { name: string } | null,
  manifest: { docs: [] as unknown[] },
  recentVaults: [] as { id: string; name: string; desktopRootPath?: string }[],
  errorCode: null as string | null,
  open: vi.fn(),
  openRecent: vi.fn(),
  forgetRecent: vi.fn(async () => {}),
  requestPermission: vi.fn(),
  scaffoldOntology: vi.fn(),
}));

vi.mock('@/entities/vault-session', () => ({ useLocalVault: () => vault,
 useLocalVaultState: () => vault,
 useLocalVaultActions: () => vault }));
vi.mock('@/features/vault-ontology', () => ({ useVaultProblemCounts: () => env.problems }));
vi.mock('@/features/mcp-connectors', () => ({ useVaultConnectors: () => env.connectors }));
vi.mock('@/features/ontology-blocks', () => ({ BlockImportModule: () => null }));
vi.mock('@/entities/library-round', () => ({
  createVaultFileRoundStore: () => ({ read: env.roundsRead }),
}));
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
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => ({ show: vi.fn() }) }));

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
  env.sourcesRead.mockReset().mockResolvedValue({ status: 'ok', bindings: [{}] });
  env.gitStatus.mockReset().mockResolvedValue({ initialized: true, branch: 'main', hasOrigin: true });
  vault.status = 'loaded';
  vault.handle = { name: 'atlas-vault' };
  vault.manifest = { docs: [] };
  vault.recentVaults = [];
  vault.forgetRecent.mockReset().mockResolvedValue(undefined);
});

describe('the Ontology folder pane', () => {
  it("keeps today's rows without Wiki write mode", () => {
    mount();
    expect(screen.getByTestId('app-settings-workspace-folder').textContent).toContain('atlas-vault');
    expect(screen.getByTestId('app-settings-vault-path').textContent).toContain('/Users/probe/atlas-vault');
    expect(screen.getByTestId('app-settings-vault-docs')).toBeTruthy();
    expect(screen.queryByTestId('app-settings-wiki-write-mode')).toBeNull();
  });

  it('says how many findings the folder has, and nothing before the answer or without one', () => {
    const caption = (problems: ProblemCounts | null) => {
      env.problems = problems;
      mount();
      const { textContent } = screen.getByTestId('app-settings-workspace-folder');
      cleanup();
      return textContent;
    };
    const silent = caption(null);
    expect(caption({ errors: 0, warnings: 0, documentsWithErrors: 0 })).toBe(silent);
    expect(caption({ errors: 2, warnings: 41, documentsWithErrors: 1 })).toMatch(/2\D+41/);
  });

  it('reads what the folder keeps and says where it lives', async () => {
    mount();
    await waitFor(() =>
      expect(screen.getByTestId('app-settings-folder-door-schedules').textContent).toContain('3 scheduled checks · 1 paused'),
    );
    expect(screen.getByTestId('app-settings-folder-door-connectors').textContent).toContain(
      '2 in this folder · 1 allowed here',
    );
    await waitFor(() =>
      expect(screen.getByTestId('app-settings-folder-door-git').textContent).toContain('Branch main · remote set'),
    );
    expect(screen.getByTestId('app-settings-folder-door-projects').textContent).toContain('1 code folder connected');
    expect(env.gitStatus).toHaveBeenCalledWith('/Users/probe/atlas-vault');
    expect(screen.getByTestId('app-settings-folder-kept').textContent).toContain('This folder');
    expect(screen.getByTestId('app-settings-folder-kept-caption').textContent).toContain('.ontology-atlas/');
  });

  it("says it couldn't read instead of reading forever", async () => {
    env.roundsRead.mockRejectedValueOnce(new Error('denied'));
    env.gitStatus.mockRejectedValueOnce(new Error('denied'));
    env.sourcesRead.mockRejectedValueOnce(new Error('denied'));
    mount();
    for (const door of ['schedules', 'git', 'projects']) {
      await waitFor(() =>
        expect(screen.getByTestId(`app-settings-folder-door-${door}`).textContent).toContain("Couldn't read"),
      );
    }
  });

  it.each(['malformed', 'unavailable'])("says it couldn't read a schedules or services file that is %s, never that the folder has none", async (status) => {
    env.roundsRead.mockResolvedValue({ status, state: { rounds: [] } });
    env.sourcesRead.mockResolvedValue({ status, bindings: [] });
    env.connectors.status = status;
    env.connectors.connectors = [];
    mount();
    for (const door of ['schedules', 'connectors', 'projects']) {
      await waitFor(() =>
        expect(screen.getByTestId(`app-settings-folder-door-${door}`).textContent).toContain("Couldn't read"),
      );
    }
  });

  it('reads nothing while no folder is loaded', () => {
    vault.status = 'idle';
    vault.handle = null;
    mount();
    expect(env.roundsRead).not.toHaveBeenCalled();
    expect(env.sourcesRead).not.toHaveBeenCalled();
    expect(env.gitStatus).not.toHaveBeenCalled();
    expect(screen.getByTestId('app-settings-folder-door-projects').textContent).toContain('Open a folder');
  });

  it('closes the sheet and leaves through a door', () => {
    const onClose = mount();
    fireEvent.click(screen.getByTestId('app-settings-folder-door-connectors'));
    expect(onClose).toHaveBeenCalled();
    expect(env.push).toHaveBeenCalledWith(expect.stringContaining('/agents/'));
  });

  it('forgets a recent folder only after the second press', async () => {
    vault.status = 'idle';
    vault.handle = null;
    vault.recentVaults = [{ id: '1', name: 'older' }];
    mount();
    const forget = screen.getByTestId('app-settings-recent-vault-forget');
    fireEvent.click(forget);
    expect(vault.forgetRecent).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(forget);
    });
    expect(vault.forgetRecent).toHaveBeenCalledWith(vault.recentVaults[0]);
  });

  it('says under the row when a folder could not be taken off the list', async () => {
    vault.status = 'idle';
    vault.handle = null;
    vault.recentVaults = [{ id: '1', name: 'older' }];
    vault.forgetRecent.mockRejectedValueOnce(new Error('store locked'));
    mount();
    const forget = screen.getByTestId('app-settings-recent-vault-forget');
    fireEvent.click(forget);
    await act(async () => {
      fireEvent.click(forget);
    });
    expect(await screen.findByTestId('app-settings-recent-vault-forget-failed')).toHaveTextContent(
      'Could not remove older from the list. Try again.',
    );
  });

  it('anchors every desktop catalog entry it draws, and draws in Korean', async () => {
    vault.manifest = { docs: [{ slug: 'project', path: 'project.md', frontmatter: { kind: 'project' } }] };
    mount('ko');
    await waitFor(() => expect(screen.getByTestId('app-settings-folder-door-git').textContent).toContain('브랜치 main'));
    for (const entry of WORKSPACE_CATALOG) {
      if (entry.id === 'folder-import') continue;
      expect(document.querySelector(`[data-setting-id="${entry.id}"]`)).not.toBeNull();
    }
    expect(screen.getByTestId('app-settings-folder-kept').textContent).toContain('이 폴더');
  });
});
