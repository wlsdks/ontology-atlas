import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ChangeBriefing, PullDescriptions, SavedPulls } from '@/shared/lib/git/tauri-change-briefing';

const mocks = vi.hoisted(() => ({ repositories: vi.fn(), saved: vi.fn(), pulls: vi.fn(), narrative: vi.fn() }));
vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock('@/shared/lib/git/tauri-change-briefing', () => ({ gitBriefingRepositories: mocks.repositories, gitBriefingSavedPullDescriptions: mocks.saved, gitBriefingPullDescriptions: mocks.pulls }));
vi.mock('@/shared/lib/llm-connection/local-endpoint', () => ({ readLocalEndpoint: () => ({ baseUrl: '', model: '' }), subscribeLocalEndpointChange: () => () => {}, isLocalEndpointReady: () => false }));
vi.mock('../../model/use-period-narrative', () => ({ usePeriodNarrative: mocks.narrative }));
vi.mock('./PeriodPlanDialog', () => ({ PeriodPlanDialog: () => null }));
vi.mock('../sources/OriginalSourceBody', () => ({ OriginalSourceBody: () => null }));
vi.mock('./PeriodRunStatus', () => ({ PeriodRunStatus: () => null, PeriodRunDetails: () => null }));
import { BriefingNarrative } from './BriefingNarrative';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const pulls = (title: string, copyKind: 'fresh' | 'saved'): PullDescriptions => ({
  status: 'measured', repository: 'owner/repo', unchecked: 0, uncheckedCommits: [], unlinked: 0,
  descriptions: [{ number: 2925, title, body: 'body', url: 'https://github.com/owner/repo/pull/2925', updatedAt: '2026-10-25T00:00:00Z', fetchedAt: '2026-10-25T01:00:00Z', digest: copyKind === 'saved' ? 'f'.repeat(64) : 'e'.repeat(64), integration: 'c'.repeat(40), copyKind }],
});

/** Renders with the saved-copy read held open until the test answers it. */
function renderHeldSavedRead(root: string) {
  let answerSaved: (value: SavedPulls) => void = () => {};
  mocks.narrative.mockReturnValue({ current: null, busy: null, failure: null, run: null, stale: false, coverage: null });
  mocks.repositories.mockResolvedValue(['owner/repo']);
  mocks.saved.mockReturnValueOnce(new Promise<SavedPulls>(resolve => { answerSaved = resolve; })).mockResolvedValue({ status: 'ready', pulls: null, omitted: 0, ignored: 0 });
  mocks.pulls.mockResolvedValue(pulls('Fresh original', 'fresh'));
  const data = { sourceRoot: root, head: 'head', snapshot: 'receipt', base: null, tip: 'tip', commits: [{ hash: 'c'.repeat(40), subject: 'Commit original', message: 'commit body', messageComplete: true, committedAt: '2026-01-01', paths: [] }] } as unknown as ChangeBriefing;
  const props = { data, period: 'period', onReadCode: vi.fn(), mode: 'summary' as const, onMode: vi.fn(), repository: 'owner/repo', setRepository: vi.fn(), coverageSeat: null };
  const view = render(<BriefingNarrative {...props} clearedAt={0} />);
  return {
    answerSaved: (title: string) => answerSaved({ status: 'ready', pulls: pulls(title, 'saved'), omitted: 0, ignored: 0 }),
    clear: () => view.rerender(<BriefingNarrative {...props} clearedAt={Date.now()} />),
  };
}

it('does not reapply a held saved-copy answer after the person read the PRs', async () => {
  const held = renderHeldSavedRead('/held-after-read');
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'readPrs' })); });
  expect(await screen.findAllByText('Fresh original')).not.toHaveLength(0);
  await act(async () => { held.answerSaved('Older saved original'); });
  expect(screen.queryByText('Older saved original')).toBeNull();
  expect(screen.getAllByText('Fresh original')).not.toHaveLength(0);
});

it('does not reapply a held saved-copy answer after the saved copies were cleared', async () => {
  const held = renderHeldSavedRead('/held-after-clear');
  await screen.findByRole('button', { name: 'readPrs' });
  await act(async () => { held.clear(); });
  await act(async () => { held.answerSaved('Older saved original'); });
  expect(screen.queryByText('Older saved original')).toBeNull();
});
