import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import koMessages from '../../../../../messages/ko.json';
import { recordApproval, listMachineApprovals } from '@/shared/lib/connectors/machine-approvals';
import { MACHINE_APPROVALS_STORAGE_KEY } from '@/shared/lib/connectors/machine-approvals-format';
import { writeUpdateAutoCheck } from '@/features/app-update';
import { OUTBOUND_DESTINATION_PLACEHOLDERS, OUTBOUND_PATHS } from '../../model/outbound-paths';
import { PRIVACY_CATALOG } from '../../model/catalog/privacy';
import { PrivacyLead, PrivacyPane } from './PrivacyPane';

const at = vi.hoisted(() => ({ isInTerminal: false }));
vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ get IS_CLAUDE_IN_TERMINAL() { return at.isInTerminal; } }));
const toast = vi.hoisted(() => ({ show: vi.fn() }));
const vault = vi.hoisted(() => ({
  recentVaults: [] as { id: string; name: string }[],
  forgetRecent: vi.fn(async () => {}),
  tellRemovals: vi.fn(async (): Promise<unknown> => ({ removals: [], unlisted: 0, undoLeft: false })),
}));

vi.mock('@/entities/vault-session', async () => ({
  ...(await vi.importActual<typeof import('@/entities/vault-session/model/local-vault/folders-not-forgotten')>('@/entities/vault-session/model/local-vault/folders-not-forgotten')),
  useLocalVault: () => vault,
  useLocalVaultState: () => vault,
  useLocalVaultActions: () => vault,
}));
const forgetEveryGrant = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/vault-index/tauri-vault-index')>()),
  forgetEveryGrant,
}));
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => toast }));

function withScope(messages: typeof enMessages, scope: string) {
  return {
    ...messages,
    nav: { ...messages.nav, settingsMenu: { ...messages.nav.settingsMenu, scope: { computer: scope } } },
  };
}

function mount(locale: 'en' | 'ko' = 'en', onShowSection = vi.fn()) {
  const messages = locale === 'en' ? withScope(enMessages, 'This computer') : withScope(koMessages as typeof enMessages, '이 컴퓨터');
  render(
    <IntlProvider locale={locale} messages={messages}>
      <PrivacyLead />
      <PrivacyPane onShowSection={onShowSection} onClose={vi.fn()} />
    </IntlProvider>,
  );
  return onShowSection;
}

beforeEach(() => {
  at.isInTerminal = false;
  let clock = Date.parse('2026-10-02T00:00:00Z');
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
  window.localStorage.clear();
  vault.recentVaults = [];
  vault.forgetRecent.mockReset();
  vault.tellRemovals.mockReset().mockResolvedValue({ removals: [], unlisted: 0, undoLeft: false });
  forgetEveryGrant.mockReset().mockResolvedValue(undefined);
});

describe('Privacy · data says what can leave and what this computer remembers', () => {
  it('lists every desktop path under what it carries, with its trigger, record and every destination', () => {
    mount();
    const groupOf = { 'what-you-send': 'sends-content', 'agent-sends': 'agent-sends', 'provider-owned': 'agent-sends', 'no-folder-content': 'no-content' } as const;
    for (const path of OUTBOUND_PATHS) {
      const row = screen.getByTestId(`app-settings-outbound-${path.id}`);
      expect(row.getAttribute('data-setting-id')).toBe('outbound');
      expect(row.closest('section')?.getAttribute('data-testid'), path.id).toBe(`app-settings-privacy-outbound-${groupOf[path.carries]}`);
      expect(row.querySelector(`[data-trigger="${path.trigger}"]`), path.id).not.toBeNull();
      expect(row.getAttribute('data-recorded'), path.id).toBe(path.recordedIn ? 'yes' : 'no');
      expect([...row.querySelectorAll('[data-host]')].map((chip) => chip.getAttribute('data-host'))).toEqual(path.hosts);
    }
    expect(screen.getByTestId('app-settings-outbound-model-providers').textContent).toContain(
      'Recorded in .ontology-atlas/llm-audit.jsonl',
    );
    expect(screen.getByTestId('app-settings-outbound-git-remote').textContent).toContain('Not recorded');
    expect(screen.getByTestId('app-settings-outbound-record-note').textContent).toContain('.ontology-atlas/llm-audit.jsonl');
    expect(screen.getByTestId('app-settings-outbound-coding-tools').textContent).toContain('Atlas does not see it');
    for (const locale of [enMessages, koMessages] as const) {
      const words = locale.settingsPrivacy.destinations as Record<string, string>;
      for (const placeholder of OUTBOUND_DESTINATION_PLACEHOLDERS) expect(words[placeholder]?.length).toBeGreaterThan(0);
    }
  });

  it('shows the update check state and sends Change to About', () => {
    writeUpdateAutoCheck('off');
    const onShowSection = mount();
    expect(screen.getByTestId('app-settings-outbound-update-state').textContent).toBe('Automatic check off');
    fireEvent.click(screen.getByTestId('app-settings-outbound-update-change'));
    expect(onShowSection).toHaveBeenCalledWith('about');
  });

  it('names allowed folders without the allowed definitions, and forgets one folder after two presses', () => {
    recordApproval('connector', '/Users/probe/alpha', 'c1', 'definition-value');
    recordApproval('round', '/Users/probe/alpha', 'r1', 'v1');
    recordApproval('round', '/Users/probe/beta', 'r1', 'v1');
    mount();
    const rows = screen.getAllByTestId('app-settings-allowances-folder');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('1 MCP server · 1 automation'),
      expect.stringContaining('1 automation'),
    ]);
    expect(screen.getByTestId('app-settings-privacy-allowances').textContent).not.toContain('definition-value');
    const forget = screen.getAllByTestId('app-settings-allowances-forget')[0]!;
    fireEvent.click(forget);
    expect(listMachineApprovals()).toHaveLength(3);
    act(() => {
      fireEvent.click(forget);
    });
    expect(listMachineApprovals()).toEqual([{ subject: 'round', folder: '/Users/probe/beta', id: 'r1' }]);
    expect(screen.getAllByTestId('app-settings-allowances-folder')).toHaveLength(1);
  });

  it('no longer lists a chat auto-approve kept before writes applied without a card', () => {
    window.localStorage.setItem(MACHINE_APPROVALS_STORAGE_KEY, JSON.stringify({ v: 1, allowed: [
      ['auto-approve', '/Users/probe/delta', 'chat', 'edit-inside-folder@1'],
      ['round', '/Users/probe/gamma', 'r1', 'v1'],
    ] }));
    mount();
    expect(screen.getAllByTestId('app-settings-allowances-folder').map((row) => row.textContent)).toEqual([
      expect.stringContaining('/Users/probe/gamma · 1 automation'),
    ]);
  });

  it('forgets every allowance with Forget all', () => {
    recordApproval('round', '/Users/probe/alpha', 'r1', 'v1');
    mount();
    const all = screen.getByTestId('app-settings-allowances-forget-all');
    fireEvent.click(all);
    act(() => {
      fireEvent.click(all);
    });
    expect(listMachineApprovals()).toEqual([]);
    expect(screen.getByTestId('app-settings-allowances-empty')).toBeTruthy();
  });

  it('forgets the whole recent list at once, and says so when it fails', async () => {
    vault.recentVaults = [
      { id: '1', name: 'alpha' },
      { id: '2', name: 'beta' },
    ];
    vault.forgetRecent.mockRejectedValueOnce(new Error('blocked'));
    mount();
    expect(screen.getByTestId('app-settings-recent-folders').textContent).toContain('2 folders');
    const all = screen.getByTestId('app-settings-recent-forget-all');
    fireEvent.click(all);
    await act(async () => {
      fireEvent.click(all);
    });
    expect(vault.forgetRecent).toHaveBeenCalledWith(vault.recentVaults);
    expect(toast.show).toHaveBeenCalledWith('Could not remove alpha and beta from the list. Try again.', 'warning');
    expect(forgetEveryGrant).not.toHaveBeenCalled();
  });

  it('says that clearing the recent list takes back every permission and deletes the undo history, before the press that does it', () => {
    vault.recentVaults = [{ id: '1', name: 'alpha' }];
    mount();
    const row = screen.getByTestId('app-settings-recent-folders');
    expect(row).toHaveTextContent("after a restart Atlas cannot read them until you choose them again, except those in ~/Ontology Atlas. The agent's undo history goes too, also for folders no longer listed.");
    fireEvent.click(screen.getByTestId('app-settings-recent-forget-all'));
    expect(row).toHaveTextContent("Press again to clear the list, permissions and undo history");
  });

  const clearAll = async () => {
    const all = screen.getByTestId('app-settings-recent-forget-all');
    fireEvent.click(all);
    await act(async () => {
      fireEvent.click(all);
    });
  };

  it('names the list of past chats, and what Atlas keeps of each, only where a panel runs Claude Code itself', () => {
    vault.recentVaults = [{ id: 'a', name: 'atlas' }];
    const { captionChats, forgetAllArmed, forgetAllArmedWithChats } = enMessages.settingsPrivacy.recent;
    for (const isInTerminal of [false, true]) {
      at.isInTerminal = isInTerminal;
      mount();
      expect(screen.getByTestId('app-settings-recent-folders').textContent?.includes(captionChats)).toBe(isInTerminal);
      fireEvent.click(screen.getByTestId('app-settings-recent-forget-all'));
      expect(screen.getByTestId('app-settings-recent-forget-all')).toHaveTextContent(isInTerminal ? forgetAllArmedWithChats : forgetAllArmed);
      cleanup();
    }
  });

  it('counts the folders no list shows, and Clear all takes their permissions back with no row left', async () => {
    vault.tellRemovals.mockResolvedValueOnce({ removals: [], unlisted: 2, undoLeft: false });
    mount();
    const row = screen.getByTestId('app-settings-recent-folders');
    await waitFor(() => expect(row).toHaveTextContent('None saved · 2 more folders Atlas may read that no list shows'));
    await clearAll();
    expect(forgetEveryGrant).toHaveBeenCalledOnce();
    await waitFor(() => expect(row).not.toHaveTextContent('no list shows'));
    expect(screen.queryByTestId('app-settings-recent-forget-all')).toBeNull();
  });

  it.each([
    ['folder-list-newer: a newer Atlas wrote it', 'A newer Atlas saved the permissions, so this Atlas cannot take them back. Clear the list in that Atlas.'],
    ['folder-traces-not-deleted: busy', "Atlas could not delete all of the agent's undo history. Clear the list again to retry."],
    ['folder-list-not-saved: the disk is full', 'The list is clear, but Atlas could not take back every permission. Try again.'],
  ])('says so when the permissions stay: %s', async (refusal, sentence) => {
    vault.recentVaults = [{ id: '1', name: 'alpha' }];
    forgetEveryGrant.mockRejectedValueOnce(refusal);
    mount();
    await clearAll();
    expect(toast.show).toHaveBeenCalledWith(sentence, 'warning');
  });

  it.each([
    ['the app gave no answer', 'untold'],
    ['a newer Atlas wrote the list', { removals: [], unlisted: null, undoLeft: false }],
  ])('keeps Clear all and says it cannot tell what no list shows: %s', async (_, told) => {
    vault.tellRemovals.mockResolvedValue(told);
    mount();
    const row = screen.getByTestId('app-settings-recent-folders');
    await waitFor(() => expect(row).toHaveTextContent('None saved · Atlas cannot tell whether it may read folders no list shows'));
    expect(screen.getByTestId('app-settings-recent-forget-all')).toBeTruthy();
  });

  it('keeps Clear all while undo history waits to be deleted', async () => {
    vault.tellRemovals.mockResolvedValue({ removals: [], unlisted: 0, undoLeft: true });
    mount();
    const row = screen.getByTestId('app-settings-recent-folders');
    await waitFor(() => expect(row).toHaveTextContent("some of the agent's undo history is not deleted yet"));
    expect(screen.getByTestId('app-settings-recent-forget-all')).toBeTruthy();
  });

  it('keeps Clear all after one that could not delete everything, though the list is empty', async () => {
    vault.tellRemovals.mockResolvedValueOnce({ removals: [], unlisted: 1, undoLeft: false });
    forgetEveryGrant.mockRejectedValueOnce('folder-traces-not-deleted: read-only');
    mount();
    await screen.findByTestId('app-settings-recent-forget-all');
    await clearAll();
    await waitFor(() => expect(screen.getByTestId('app-settings-recent-folders')).not.toHaveTextContent('no list shows'));
    await clearAll();
    expect(forgetEveryGrant).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('app-settings-recent-forget-all')).toBeNull();
  });

  it('draws in Korean', () => {
    mount('ko');
    expect(screen.getByTestId('app-settings-privacy-outbound-sends-content').textContent).toContain('폴더 내용 전송');
    expect(screen.getByTestId('app-settings-outbound-git-remote').textContent).toContain('Git 원격 저장소');
  });

  it('anchors every catalog entry the desktop pane draws', () => {
    recordApproval('round', '/Users/probe/alpha', 'r1', 'v1');
    mount();
    for (const entry of PRIVACY_CATALOG) {
      expect(document.querySelector(`[data-setting-id="${entry.id}"]`)).not.toBeNull();
    }
  });
});
