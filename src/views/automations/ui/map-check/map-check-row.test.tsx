import { parseSearch } from '@/shared/lib/navigation/atlas-search';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ja from '../../../../../messages/ja.json';
import ko from '../../../../../messages/ko.json';
import zh from '../../../../../messages/zh.json';
import type { MapCheckCounts, MapCheckRun, MapCheckSchedule, RoundPassEntry } from '@/entities/library-round';
import type { MapCheckRunnerValue, SchedulesRunnerValue } from '@/features/library-rounds';

import { AutomationsPage } from '../AutomationsPage';

vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({ status: 'idle', open: vi.fn() });
  return { useLocalVault: readVault, useLocalVaultState: readVault, useLocalVaultActions: readVault };
});
const replace = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ replace }) };
});
afterEach(() => replace.mockClear());

const CATALOGS = { en, ko, ja, zh };
const NIGHTLY: MapCheckSchedule = {
  id: 'nightly', name: 'Check the map', kind: 'mapCheck', cadence: { daily: '03:00', weekdaysOnly: false }, enabled: true,
  createdAt: '2026-12-16T00:00:00.000Z', nextDueAt: '2099-12-18T03:00:00.000Z',
};
const COUNTS: MapCheckCounts = {
  concepts: 84, compared: 84, notDated: 0, partlyListed: false, hasCode: true, totalFindings: 63, newFindings: 3, foundConcepts: 55, newConcepts: 2, tooMany: false, newKnown: true,
};
const checked = (change: Partial<MapCheckCounts> = {}, otherBranch: string | null = null): MapCheckRun => ({
  v: 1, id: 'm1', roundId: 'nightly', roundName: 'Check the map', kind: 'mapCheck', trigger: 'clock', startedAt: '2026-12-17T03:00:00.000Z',
  endedAt: '2026-12-17T03:00:02.000Z', outcome: 'checked', end: 'checked', counts: { ...COUNTS, ...change }, branch: 'main', otherBranch, detail: null, wallMs: 1, cpuMs: 1,
});
const ended = (end: MapCheckRun['end'], detail: string | null = null): MapCheckRun => ({ ...checked(), outcome: 'notChecked', end, counts: null, detail });

function runner(mapCheck: Partial<MapCheckRunnerValue>, overrides: Partial<SchedulesRunnerValue> = {}): SchedulesRunnerValue {
  return {
    storeStatus: 'ok', state: { v: 1, rounds: [] }, rounds: [], ledger: { status: 'read', entries: [] }, running: null, agent: 'none', agentLabel: null, services: { status: 'read', rows: [] }, revision: 1,
    notAllowedHere: new Set(), changedSinceAllowed: new Set(), unrecorded: new Map(), inRepository: true,
    allow: vi.fn(() => true), save: vi.fn(async () => ({ ok: true, startedNow: false })), update: vi.fn(async () => true), remove: vi.fn(async () => true),
    setEnabled: vi.fn(async () => true), runNow: vi.fn(), undoRecheck: vi.fn(async () => null), refresh: vi.fn(async () => undefined),
    mapCheck: { storeStatus: 'ok', schedules: [NIGHTLY], runs: [], waiting: new Set(), unrecorded: new Map(), finishedId: null, readFinished: async () => ({ status: 'none' }), ...mapCheck },
    ...overrides,
  };
}

const draw = (value: SchedulesRunnerValue, search = '', locale: keyof typeof CATALOGS = 'en') => render(
  <IntlProvider locale={locale} messages={CATALOGS[locale]} onError={(error) => { throw error; }}>
    <AutomationsPage search={parseSearch(search)} runner={value} />
  </IntlProvider>,
);
const said = () => [...screen.getByTestId('map-check-status').querySelectorAll('p')].map((line) => line.textContent);
const NO_CODE = "This folder is not connected to code, so Atlas compared only each area's description with its list of concepts.";

describe('a map check in Automations', () => {
  it('calls a schedule new only when its history was read', () => {
    const { rerender } = draw(runner({}));
    expect(screen.getByTestId('automation-nightly')).toHaveTextContent(CATALOGS.en.automations.outcome.none);
    rerender(<></>);
    draw(runner({}, { ledger: { status: 'unread' } }));
    expect(screen.getByTestId('automation-nightly')).toHaveTextContent(CATALOGS.en.automations.outcome.unread);
  });

  it.each<[string, MapCheckRun, string, string[]]>([
    ['something new', checked(), 'Checked', ['84 concepts compared: 2 new to recheck, 55 found by this check in all.']],
    ['nothing new', checked({ newFindings: 0, newConcepts: 0 }), 'Checked', ['84 concepts compared. Nothing new since the last check; this check found 55 still to recheck.']],
    ['nothing found', checked({ totalFindings: 0, newFindings: 0, foundConcepts: 0, newConcepts: 0 }), 'Checked', ['84 concepts compared. This check found nothing to recheck.']],
    ['the earlier result unusable', checked({ newFindings: 0, newConcepts: 0, newKnown: false }), 'Checked',
      ['84 concepts compared; this check found 55 to recheck. The last check could not be read or left something out, so Atlas cannot say which are new.']],
    ['too many to keep', checked({ totalFindings: 6_200, newFindings: 0, newConcepts: 0, foundConcepts: null, tooMany: true, newKnown: false }), 'Checked',
      ['84 concepts compared; this check found 6,200 things to recheck.', 'More than 5,000 things were found, so Atlas counted them without marking which are new.']],
    ['some not compared, folders not read, no code, another branch', checked({ notDated: 3, partlyListed: true, hasCode: false }, 'main'), 'Checked',
      ['84 concepts compared: 2 new to recheck, 55 found by this check in all.', '3 concepts could not be compared.', 'Some folders were not read, so any concepts in them were not compared.', NO_CODE,
        'The last check ran on main, so “new” compares that branch with this one.']],
    ['nothing comparable', ended('nothingCompared'), 'Not compared', ['None of the concepts could be compared, so this check does not count.']],
    ['no concepts', checked({ concepts: 0, compared: 0, totalFindings: 0, newFindings: 0, hasCode: false }), 'Checked', ['0 concepts compared. This check found nothing to recheck.']],
    ['no Git', ended('noGit'), 'Not compared', ['This folder is not in a Git repository, so nothing could be compared.']],
    ['stopped', ended('stopped'), 'Stopped', ['Stopped before it finished, so this check does not count. No document was changed, and the last finished check still stands.']],
    ['over time', ended('overTime'), 'Stopped', ['Stopped after 5 minutes, before it finished, so this check does not count. No document was changed. Press Run now to try again.']],
    ['the folder unreadable', ended('failedFolder'), 'Failed', [en.automations.mapCheck.failed.folder]],
    ['Git silent', ended('failedGit', 'fatal: bad object'), 'Failed',
      ['Git did not answer (fatal: bad object), so nothing was compared and this check does not count. Open Git to see what it reports, then press Run now.']],
    ['Git silent without a reason', ended('failedGit'), 'Failed',
      ['Git did not answer, so nothing was compared and this check does not count. Open Git to see what it reports, then press Run now.']],
    ['the result unsaved', ended('failedRecord'), 'Failed',
      ['The result could not be saved to .ontology-atlas/map-check-result.json, so this check does not count. Check that the folder can be written, then press Run now.']],
  ])('says only what ran: %s', (_, run, outcome, lines) => {
    draw(runner({ runs: [run] }));
    expect(said()).toEqual(lines);
    expect(within(screen.getByTestId('automation-nightly')).getByText(outcome)).toBeInTheDocument();
    const history = screen.getByTestId('automations-last-run');
    expect(history).toHaveTextContent(outcome);
    for (const line of lines) expect(history).toHaveTextContent(line);
    expect(screen.queryByTestId('map-check-open-changes') !== null).toBe((run.counts?.totalFindings ?? 0) > 0);
  });

  it.each(['ko', 'ja', 'zh'] as const)('has every sentence in %s', (locale) => {
    const runs = [checked({ notDated: 3, partlyListed: true, hasCode: false }, 'main'), checked({ newFindings: 0 }), checked({ totalFindings: 0 }), checked({ newKnown: false }),
      checked({ foundConcepts: null, tooMany: true, newKnown: false }), ...(['nothingCompared', 'noGit', 'stopped', 'overTime', 'failedFolder', 'failedGit', 'failedRecord'] as const).map((end) => ended(end, 'x'))];
    const lines = runs.flatMap((run) => {
      const { unmount } = draw(runner({ runs: [run] }), '', locale);
      const now = said();
      unmount();
      return now;
    });
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) expect(line).not.toMatch(/mapCheck|\{|concept/);
  });

  it('keeps the same strip under the row while it waits and while it runs', () => {
    const runs = [checked()];
    const { unmount } = draw(runner({ runs, waiting: new Set(['nightly']) }));
    expect(said()).toEqual([en.automations.mapCheck.waiting]);
    expect(screen.getByTestId('map-check-open-changes')).toBeInTheDocument();
    expect(screen.getByTestId('automations-run-now')).toBeEnabled();
    unmount();
    draw(runner({ runs }, { running: { roundId: 'nightly', roundName: 'Check the map', startedAt: '2026-12-17T03:00:00.000Z', phase: 'checking' } }));
    expect(said()).toEqual([en.automations.mapCheck.working]);
  });

  it('reads paused, and off on this computer with its whole definition and one press', () => {
    const { unmount } = draw(runner({ schedules: [{ ...NIGHTLY, enabled: false }] }));
    expect(screen.getByTestId('automation-nightly')).toHaveTextContent(en.automations.state.paused);
    expect(said()).toEqual([en.automations.noRuns]);
    unmount();
    const value = runner({}, { notAllowedHere: new Set(['nightly']) });
    draw(value);
    expect(screen.getByTestId('automation-nightly')).toHaveTextContent(en.automations.allowHere.state);
    expect(screen.getByTestId('automation-allow-here-line')).toHaveTextContent('Check the map by fixed rules · Daily at 03:00 · the whole folder');
    fireEvent.click(screen.getByTestId('automation-allow-here-button'));
    expect(value.allow).toHaveBeenCalledWith('nightly');
  });

  it('names the file that refused the record, and the schedule file it cannot read', () => {
    const { unmount } = draw(runner({ unrecorded: new Map([['nightly', { run: checked(), files: ['.ontology-atlas/rounds-ledger.jsonl'] }]]) }));
    expect(said().at(-1)).toContain('.ontology-atlas/rounds-ledger.jsonl');
    expect(screen.getByTestId('automation-nightly')).toHaveTextContent(en.automations.unrecorded.short);
    unmount();
    draw(runner({ schedules: [], storeStatus: 'malformed' }));
    expect(screen.getByTestId('automations-empty-workbench')).toHaveTextContent('Atlas could not read .ontology-atlas/map-check-schedule.json');
  });

  it('joins the runs of the other schedules, newest first, and follows the selected row', () => {
    const review: RoundPassEntry = { v: 1, id: 'p1', roundId: 'review', roundName: 'Morning review', kind: 'ontology', startedAt: '2026-12-17T09:00:00Z', endedAt: '2026-12-17T09:01:00Z',
      outcome: 'reviewed', checked: 0, stale: [], written: [], refused: [], called: [], agentTurns: 1, summary: 'One gap', trigger: 'clock' };
    draw(runner({ runs: [checked()] }, { ledger: { status: 'read', entries: [review] },
      rounds: [{ id: 'review', name: 'Morning review', kind: 'ontology', cadence: { every: '6h' }, enabled: true, createdAt: '2026-12-16T00:00:00Z', nextDueAt: '2099-01-01T00:00:00Z' }] }));
    const ids = () => [...screen.getByTestId('automations-history').querySelectorAll('[data-run-id]')].map((item) => item.getAttribute('data-run-id'));
    expect(ids()).toEqual(['p1', 'm1']);
    fireEvent.click(screen.getByTestId('automation-nightly'));
    expect(ids()).toEqual(['m1']);
  });

  it('opens on the nightly chain from its address and saves it, with the agent absent', async () => {
    const value = runner({ schedules: [] });
    draw(value, 'kind=ontology&start=map-check');
    expect(replace, 'a reload shows the schedules, not the blocks again').toHaveBeenCalledWith('/automations/?kind=ontology');
    expect(screen.getByTestId('automation-block-do')).toHaveAttribute('data-block', 'checkMap');
    expect(screen.getByTestId('automation-preview')).toHaveTextContent('Daily at 03:00, while Atlas is open, Atlas compares every concept with your files and Git by fixed rules');
    expect(screen.queryByTestId('automation-no-agent')).toBeNull();
    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(value.save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'mapCheck', name: 'Check the map every night', cadence: { daily: '03:00', weekdaysOnly: false } })));
  });

  it('reaches the same chain from New automation, keeping a cadence the person already chose', () => {
    draw(runner({ schedules: [] }));
    const pickCheck = () => {
      fireEvent.click(screen.getByTestId('automation-block-do'));
      fireEvent.click(screen.getByTestId('automation-change-block'));
      fireEvent.click(screen.getByTestId('automation-pick-checkMap'));
    };
    fireEvent.click(screen.getByTestId('automations-new'));
    pickCheck();
    expect(screen.getByTestId('automation-block-when')).toHaveTextContent('Daily at 03:00');
    fireEvent.click(screen.getByTestId('automation-cancel'));
    fireEvent.click(screen.getByTestId('automations-new'));
    fireEvent.click(screen.getByTestId('automation-block-when'));
    fireEvent.click(screen.getByRole('radio', { name: 'Day' }));
    pickCheck();
    expect(screen.getByTestId('automation-block-when')).toHaveTextContent('Daily at 09:00');
  });
});
