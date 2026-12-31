import { parseSearch } from '@/shared/lib/navigation/atlas-search';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { RoundPassEntry, RoundRecord, ScheduleRecord } from '@/entities/library-round';
import type { SchedulesRunnerValue } from '@/features/library-rounds';

import { answerAskedClose } from '@/shared/lib/navigation/unsaved-text';
import { AutomationsPage } from './AutomationsPage';

const mocks = vi.hoisted(() => ({ push: vi.fn(), open: vi.fn(), vault: {} as Record<string, unknown> }));
vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/entities/vault-session', () => {
 const readVault = () => ({ status: 'idle', open: mocks.open, ...mocks.vault });
 return { useLocalVault: readVault,
 useLocalVaultState: readVault,
 useLocalVaultActions: readVault };
});
let search = '';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: () => '/shop',
}));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: mocks.push }) };
});

const ran = (...entries: RoundPassEntry[]) => ({ status: 'read' as const, entries, newer: 0, damaged: 0 });

function runner(overrides: Partial<SchedulesRunnerValue> = {}): SchedulesRunnerValue {
  return {
    storeStatus: 'ok',
    state: { v: 1, rounds: [] },
    rounds: [],
    ledger: { status: 'read', entries: [], newer: 0, damaged: 0 },
    running: null,
    agent: 'ready',
    agentLabel: 'Claude',
    revision: 1,
    notAllowedHere: new Set(),
    changedSinceAllowed: new Set(),
    unrecorded: new Map(),
    allow: vi.fn(() => true),
    save: vi.fn(async () => ({ ok: true, startedNow: false })),
    update: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    setEnabled: vi.fn(async () => true),
    runNow: vi.fn(),
    undoRecheck: vi.fn(async () => null),
    handover: null,
    handOver: vi.fn(),
    stopHandover: vi.fn(),
    inRepository: true,
    refresh: vi.fn(async () => undefined),
    mapCheck: { storeStatus: 'missing', schedules: [], runs: [], waiting: new Set(), unrecorded: new Map(), finishedId: null, readFinished: async () => ({ status: 'none' }) },
    ...overrides,
  };
}

function pass(overrides: Partial<RoundPassEntry> = {}): RoundPassEntry {
  return { id: 'p', roundId: 'r', roundName: 'Pages match sources', kind: 'consistency',
    startedAt: '2026-09-25T15:08:00Z', endedAt: '2026-09-25T15:08:01Z', outcome: 'held', checked: 2, stale: [],
    written: [], refused: [], called: [], agentTurns: 0, summary: '', trigger: 'clock', ...overrides };
}

function renderPage(value: SchedulesRunnerValue | null = runner()) {
  return render(
    <IntlProvider locale="en" messages={en}>
      <AutomationsPage search={parseSearch(search)} runner={value} />
    </IntlProvider>,
  );
}

/** Opens a schedule row's menu and presses one of its items. */
function chooseFromRowMenu(roundId: string, itemTestId: string) {
  fireEvent.click(within(screen.getByTestId(`automation-${roundId}`)).getByTestId('automations-row-menu'));
  fireEvent.click(within(screen.getByRole('menu')).getByTestId(itemTestId));
}

afterEach(() => {
  search = '';
  mocks.vault = {};
  mocks.push.mockClear();
});

describe('Automations manager', () => {
  it.each(['ontology', 'documents'])('a folder without a schedule file can create its first %s schedule', (lane) => {
    search = `kind=${lane}`;
    const value = runner({ storeStatus: 'missing' });
    renderPage(value);
    expect(screen.getByTestId('automations')).toHaveAttribute('data-automations-state', 'ready');
    expect(screen.queryByText(en.automations.malformedTitle)).not.toBeInTheDocument();
    const step = lane === 'ontology' ? 'recheckConcepts' : 'checkSources';
    fireEvent.click(screen.getByTestId(`automation-start-${step}`));
    expect(screen.getByTestId('automation-builder')).toHaveAttribute('data-chain-valid', 'true');
    expect(screen.getByTestId('automation-block-do')).toHaveAttribute('data-block', step);
    expect(screen.getByTestId('automation-block-do')).toHaveFocus();
    expect(value.save).not.toHaveBeenCalled();
  });

  it('opens a read-only ontology schedule from the manager and saves an ontology round', async () => {
    const value = runner();
    renderPage(value);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.automations.title);
    expect(screen.getByTestId('automations-tab-ontology')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByTestId('automation-start-reviewOntology'));
    expect(screen.getByRole('heading', { name: en.automations.builder.newTitle })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(value.save).toHaveBeenCalledTimes(1));
    expect(value.save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ontology', cadence: { every: '6h' }, enabled: true }));
  });

  it.each([[10, 'Every 10 minutes'], [120, 'Every 2 hours'], [720, 'Every 12 hours']] as const)('shows the stored interval of %i minutes in the schedule row', (minutes, label) => {
    search = 'kind=documents';
    const round: RoundRecord = { id: 'interval', kind: 'consistency', name: 'Interval check', enabled: false,
      cadence: { everyMinutes: minutes }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    renderPage(runner({ rounds: [round] }));
    expect(screen.getByTestId('automation-interval')).toHaveTextContent(label);
  });

  it('starts a fresh ontology draft after cancellation', async () => {
    renderPage();
    fireEvent.click(screen.getByTestId('automation-start-reviewOntology'));
    fireEvent.change(screen.getByTestId('automation-name'), { target: { value: 'Discard this name' } });
    fireEvent.change(screen.getByTestId('automation-focus'), { target: { value: 'Discard this scope' } });
    fireEvent.click(screen.getByTestId('automation-block-when'));
    fireEvent.click(screen.getByRole('radio', { name: 'Day' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    act(() => answerAskedClose(true));
    await waitFor(() => expect(screen.queryByTestId('automation-builder')).not.toBeInTheDocument());
    expect(screen.getByTestId('automation-start-reviewOntology')).toHaveFocus();
    fireEvent.click(screen.getByTestId('automation-start-reviewOntology'));
    expect(screen.getByTestId('automation-name')).toHaveValue(en.automations.ontology.defaultName);
    expect(screen.getByTestId('automation-focus')).toHaveValue('');
    fireEvent.click(screen.getByTestId('automation-block-when'));
    expect(screen.getByRole('radio', { name: 'Hours' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', 'every 6 hours');
  });

  it('shows a completed ontology review as a review result with its read receipt', () => {
    const round: RoundRecord = {
      id: 'ontology-1',
      name: 'Source gaps',
      kind: 'ontology',
      cadence: { every: '6h' },
      enabled: true,
      query: 'source binding gaps',
      createdAt: '2026-09-20T08:00:00.000Z',
      nextDueAt: '2026-09-20T14:00:00.000Z',
    };
    const entry: RoundPassEntry = {
      id: 'pass-1',
      roundId: round.id,
      roundName: round.name,
      kind: 'ontology',
      startedAt: '2026-09-20T08:00:00.000Z',
      endedAt: '2026-09-20T08:01:00.000Z',
      outcome: 'reviewed',
      checked: 0,
      stale: [],
      written: [],
      refused: [],
      called: ['mcp__atlas-vault__query_ontology'],
      agentTurns: 1,
      summary: 'Review only · one source binding gap',
      trigger: 'clock',
    };
    renderPage(runner({ rounds: [round], state: { v: 1, rounds: [round] }, ledger: ran(entry) }));

    const row = screen.getByTestId('automation-ontology-1');
    expect(row).toHaveTextContent(en.automations.outcome.reviewed);
    expect(within(row).getByTestId('automation-summary')).toHaveAttribute('title', 'Review only · one source binding gap');
    expect(screen.getByTestId('automations-last-run')).toHaveTextContent('one source binding gap');
    expect(screen.getByTestId('automations-last-run')).not.toHaveTextContent('query_ontology');
    fireEvent.click(screen.getByRole('button', { name: en.automations.toolActivity }));
    expect(screen.getByRole('dialog', { name: en.automations.toolActivity })).toHaveTextContent('query_ontology');
  });

  const factsOf = (step: string) => screen.getByTestId(`automation-start-${step}`).textContent;

  it('says of a schedule that asks the person’s own Claude Code that only Run now starts it', () => {
    const round: RoundRecord = { id: 'review', kind: 'ontology', name: 'Review', enabled: true, cadence: { every: 'hour' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    renderPage(runner({ rounds: [round] }));
    const row = screen.getByTestId(`automation-${round.id}`);
    expect(row).toHaveTextContent(en.automations.startsOnPress);
    expect(row).toHaveTextContent(en.automations.state.onPress);
  });

  it('asks one question over the things a lane can run, each saying what it uses and changes', () => {
    renderPage(runner({ storeStatus: 'missing' }));
    const { start, builder } = en.automations;
    const page = screen.getByTestId('automations-empty-workbench');
    expect(within(page).getByRole('heading', { name: start.title })).toBeInTheDocument();
    expect(within(page).getAllByRole('button').map((row) => row.dataset.testid)).toEqual(
      ['automation-start-recheckConcepts', 'automation-start-reviewOntology', 'automation-start-checkMap']);
    expect(factsOf('recheckConcepts')).toBe([builder.block.recheckConcepts.name, builder.block.recheckConcepts.hint, start.agent.used, start.change.commitsMarks].join(''));
    expect(factsOf('checkMap')).toBe([builder.block.checkMap.name, builder.block.checkMap.hint, start.agent.none, start.change.changesNothing].join(''));
    expect(screen.queryByTestId('automations-new')).toBeNull();
  });

  it('says a source check left for review uses no agent, and an import adds sources', () => {
    search = 'kind=documents';
    renderPage(runner({ storeStatus: 'missing', agent: 'none' }));
    const { start } = en.automations;
    expect(factsOf('checkSources')).toContain(start.agent.none + start.change.changesNothing);
    expect(factsOf('importService')).toContain(start.agent.missing + start.change.addsSourcesAndDrafts);
  });

  it('offers no recheck outside a Git repository, and says why', () => {
    renderPage(runner({ storeStatus: 'missing', inRepository: false }));
    const row = screen.getByTestId('automation-start-recheckConcepts');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveAccessibleDescription(en.automations.start.onlyInGit);
    fireEvent.click(row);
    expect(screen.queryByTestId('automation-builder')).toBeNull();
  });

  it('offers the folder, not a schedule, where no schedule can exist yet', () => {
    renderPage(runner({ storeStatus: 'no-vault' }));
    const stage = screen.getByTestId('automations-empty-workbench');
    expect(stage).toHaveTextContent(en.automations.openFolderDescription);
    expect(within(stage).getAllByRole('button')).toEqual([screen.getByTestId('automations-open-vault')]);
    expect(screen.queryByTestId('automations-new')).toBeNull();
  });

  it('swaps the stage for the list when the first schedule is saved, and offers the header button from then on', () => {
    const round: RoundRecord = { id: 'first', kind: 'ontology', name: 'Morning review', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const view = renderPage(runner({ storeStatus: 'missing' }));
    expect(screen.queryByTestId('automations-new')).toBeNull();
    view.rerender(
      <IntlProvider locale="en" messages={en}>
        <AutomationsPage search={parseSearch(search)} runner={runner({ rounds: [round], state: { v: 1, rounds: [round] } })} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('automations-new')).toBeInTheDocument();
    expect(screen.getByTestId('automations-list-count')).toHaveTextContent('1');
    const row = screen.getByTestId('automation-first');
    expect(row).toHaveAttribute('aria-selected', 'false');
    expect(row.parentElement?.className).toMatch(/arriving|motion-swap-in/);
    const leaving = screen.queryByTestId('automations-empty-workbench');
    if (leaving) expect(leaving.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('an empty lane is a stage and a lane with a schedule is a list', () => {
    const round: RoundRecord = { id: 'first', kind: 'ontology', name: 'Morning review', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const view = renderPage(runner({ storeStatus: 'missing' }));
    expect(document.querySelector('[data-placement]')).toHaveAttribute('data-placement', 'stage');
    view.unmount();
    renderPage(runner({ rounds: [round], state: { v: 1, rounds: [round] } }));
    expect(document.querySelector('[data-placement]')).toHaveAttribute('data-placement', 'list');
  });

  it('loading shows only the wait, without the lede', () => {
    renderPage(runner({ storeStatus: 'loading' }));
    expect(screen.getByTestId('automations-loading')).toBeInTheDocument();
    expect(screen.queryByText(en.automations.lede)).toBeNull();
    expect(document.querySelector('[data-placement]')).toBeNull();
  });

  it('moves to the Documents lane when a chain built on the Ontology tab saves a source check, and the row arrives there', async () => {
    const review: RoundRecord = { id: 'review', kind: 'ontology', name: 'Morning review', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const existing: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T09:00:00Z', places: [{ kind: 'vault', paths: [] }] };
    let rounds: RoundRecord[] = [review, existing];
    const value = runner({ rounds, state: { v: 1, rounds },
      save: vi.fn(async (round: ScheduleRecord) => { rounds = [...rounds, round as RoundRecord]; return { ok: true, startedNow: true }; }) });
    const view = renderPage(value);

    fireEvent.click(screen.getByTestId('automations-new'));
    fireEvent.click(screen.getByTestId('automation-change-block'));
    fireEvent.click(screen.getByTestId('automation-pick-checkSources'));
    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(value.save).toHaveBeenCalledOnce());
    const saved = vi.mocked(value.save).mock.calls[0]![0];
    expect(saved.kind).toBe('consistency');
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expect.stringContaining('kind=documents')));

    search = 'kind=documents';
    view.rerender(
      <IntlProvider locale="en" messages={en}>
        <AutomationsPage search={parseSearch(search)} runner={{ ...value, rounds, state: { v: 1, rounds } }} />
      </IntlProvider>,
    );
    expect(screen.queryByTestId('automation-builder')).toBeNull();
    expect(screen.getByTestId('automations-tab-documents')).toHaveAttribute('aria-selected', 'true');
    const row = screen.getByTestId(`automation-${saved.id}`);
    expect(row.parentElement?.className).toMatch(/arriving|motion-swap-in/);
    expect(screen.getByTestId('automation-docs').parentElement?.className ?? '').not.toMatch(/arriving|motion-swap-in/);
  });

  it('keeps the document lane a real tabpanel while the builder replaces its list, and Escape returns without writing', () => {
    search = 'kind=documents';
    const value = runner();
    renderPage(value);

    expect(screen.getByTestId('automations-tab-documents')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'automations-tabpanel-documents');
    fireEvent.click(screen.getByTestId('automation-start-checkSources'));
    expect(screen.getByRole('tabpanel')).toContainElement(screen.getByTestId('automation-builder'));
    fireEvent.keyDown(screen.getByTestId('automation-block-do'), { key: 'Escape' });
    expect(screen.queryByTestId('automation-builder')).not.toBeInTheDocument();
    expect(screen.getByTestId('automation-start-checkSources')).toHaveFocus();
    expect(value.save).not.toHaveBeenCalled();
  });
  it('opens the folder picker in the app without offering to download the app again', () => {
    renderPage(runner({ storeStatus: 'no-vault' }));
    fireEvent.click(screen.getByTestId('automations-open-vault'));
    expect(mocks.open).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link', { name: /get the app/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('automations-new')).not.toBeInTheDocument();
  });

  it.each(['ontology', 'documents'])('says on the %s tab that a newer Atlas made a schedule it cannot show, with schedules or without', (lane) => {
    search = `kind=${lane}`;
    const newer = [{ id: 'n', kind: 'tidy' }];
    const { unmount } = renderPage(runner({ state: { v: 1, rounds: [], newer } }));
    expect(screen.getByTestId('schedules-newer')).toHaveTextContent('1 schedule in this folder was made by a newer Atlas');
    unmount();
    const shown: RoundRecord = { id: 'shown', kind: lane === 'ontology' ? 'ontology' : 'consistency', name: 'Shown', enabled: true,
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    renderPage(runner({ rounds: [shown], state: { v: 1, rounds: [shown], newer } }));
    expect(screen.getByTestId(`automation-${shown.id}`)).toBeInTheDocument();
    expect(screen.getByTestId('schedules-newer')).toBeInTheDocument();
  });

  it('keeps loading and malformed stores out of schedule actions, with a retry', () => {
    const value = runner({ storeStatus: 'loading' });
    const view = renderPage(value);
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('automations-new')).not.toBeInTheDocument();
    view.unmount();
    const failed = runner({ storeStatus: 'malformed' });
    renderPage(failed);
    fireEvent.click(screen.getByRole('button', { name: en.automations.retry }));
    expect(failed.refresh).toHaveBeenCalledTimes(1);
  });

  it('says the folder cannot be reached, not that the file needs fixing, when reading it failed', () => {
    const unreachable = runner({ storeStatus: 'unavailable' });
    renderPage(unreachable);
    expect(screen.getByTestId('automations')).toHaveAttribute('data-automations-state', 'unavailable');
    expect(screen.getByText(en.automations.unavailableTitle)).toBeInTheDocument();
    expect(screen.queryByText(en.automations.malformedTitle)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.automations.retry }));
    expect(unreachable.refresh).toHaveBeenCalledTimes(1);
  });

  it('selects the schedule a link names and narrows the run history to it, until Show all', () => {
    search = 'kind=documents&round=second';
    const first: RoundRecord = { id: 'first', kind: 'consistency', name: 'First check', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const ledger = [pass({ id: 'p-first', roundId: 'first' }), pass({ id: 'p-second', roundId: 'second' })];
    renderPage(runner({ rounds: [first, { ...first, id: 'second', name: 'Second check' }], ledger: ran(...ledger) }));
    expect(screen.getByTestId('automation-second')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('automation-first')).toHaveAttribute('aria-selected', 'false');
    const history = screen.getByTestId('automations-run-ledger');
    expect(within(history).getByRole('heading', { level: 2 })).toHaveTextContent('Second check');
    expect(within(history).getByTestId('round-ledger-pass-p-second')).toBeInTheDocument();
    expect(within(history).queryByTestId('round-ledger-pass-p-first')).toBeNull();

    fireEvent.click(screen.getByTestId('automation-first'));
    expect(screen.getByTestId('automation-first')).toHaveAttribute('aria-selected', 'true');
    expect(within(history).getByRole('heading', { level: 2 })).toHaveTextContent('First check');
    expect(within(history).getByTestId('round-ledger-pass-p-first')).toBeInTheDocument();
    expect(within(history).queryByTestId('round-ledger-pass-p-second')).toBeNull();

    fireEvent.click(within(history).getByRole('button', { name: en.automations.showAll }));
    expect(screen.getByTestId('automation-first')).toHaveAttribute('aria-selected', 'false');
    expect(within(history).getByRole('heading', { level: 2 })).toHaveTextContent(en.automations.historyTitle);
    expect(within(history).getByTestId('round-ledger-pass-p-first')).toBeInTheDocument();
    expect(within(history).getByTestId('round-ledger-pass-p-second')).toBeInTheDocument();
  });

  it('comes back to the schedule left open in each lane, and a link still opens its own', () => {
    mocks.vault = { handle: {} };
    search = 'kind=documents';
    const first: RoundRecord = { id: 'first', kind: 'consistency', name: 'First check', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const value = runner({ rounds: [first, { ...first, id: 'second', name: 'Second check' }], ledger: ran(pass({ roundId: 'first' })) });
    const isOpen = (id: string) => screen.getByTestId(`automation-${id}`).getAttribute('aria-selected');
    const visit = renderPage(value);
    fireEvent.click(screen.getByTestId('automation-first'));
    visit.unmount();

    const back = renderPage(value);
    expect([isOpen('first'), isOpen('second')]).toEqual(['true', 'false']);
    back.unmount();

    search = 'kind=documents&round=second';
    renderPage(value);
    expect([isOpen('first'), isOpen('second')]).toEqual(['false', 'true']);
  });

  it.each([
    ['a newer Atlas wrote', { newer: 2, damaged: 0 }, 'automations-history-newer', "2 lines of this folder's run history were written by a newer Atlas"],
    ['are damaged', { newer: 0, damaged: 1 }, 'automations-history-damaged', "1 line of this folder's run history is damaged or cut short"],
  ])('says how many lines of the history %s, and never that nothing ran', (_, counts, testId, sentence) => {
    search = 'kind=documents';
    const docs: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    renderPage(runner({ rounds: [docs], ledger: { status: 'read', entries: [], ...counts } }));
    expect(within(screen.getByTestId('automations-run-ledger')).getByTestId(testId)).toHaveTextContent(sentence);
    expect(screen.getByTestId('automation-docs')).toHaveTextContent(en.automations.runsPartlyRead);
    expect(document.body).not.toHaveTextContent(en.automations.noRuns);
  });

  it('draws the documents run history only once a document pass has run', () => {
    search = 'kind=documents';
    const docs: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    const asleep = pass({ id: 'sleep', roundId: undefined, outcome: 'asleep' });
    const view = renderPage(runner({ rounds: [docs], ledger: ran(asleep, pass({ id: 'review', kind: 'ontology' })) }));
    expect(screen.queryByTestId('automations-run-ledger')).toBeNull();
    view.unmount();
    renderPage(runner({ rounds: [docs], ledger: ran(asleep, pass({ id: 'held', roundId: 'docs' })) }));
    const history = screen.getByTestId('automations-run-ledger');
    expect(within(history).getByRole('heading', { level: 2 })).toHaveTextContent(en.automations.historyTitle);
    expect(within(history).getByTestId('round-ledger-pass-held')).toBeInTheDocument();
    expect(within(history).getByTestId('round-ledger-show-sleep')).not.toBeChecked();
  });

  it('says what stopped a failed pass and what to do next, instead of the raw error', () => {
    search = 'kind=documents';
    const round: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    const failed: RoundPassEntry = { id: 'err', roundId: round.id, roundName: round.name, kind: 'consistency',
      startedAt: '2026-09-25T15:08:00Z', endedAt: '2026-09-25T15:08:01Z', outcome: 'failed', checked: 0, stale: [],
      written: [], refused: [], called: [], agentTurns: 0, summary: 'No such file or directory (os error 2)', trigger: 'clock' };
    const view = renderPage(runner({ rounds: [round], ledger: ran(failed) }));
    expect(screen.getByTestId('automation-summary'))
      .toHaveTextContent(en.automations.failedError.replace('{detail}', 'No such file or directory (os error 2)'));
    view.unmount();
    renderPage(runner({ rounds: [round], ledger: ran({ ...failed, summary: 'no-manifest' }) }));
    expect(screen.getByTestId('automation-summary')).toHaveTextContent(en.automations.failedFolderNotRead);
  });

  it('names the page a run put back and why, instead of a failure with no result', () => {
    search = 'kind=documents';
    const round: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'redraft',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    const putBack: RoundPassEntry = { id: 'undo', roundId: round.id, roundName: round.name, kind: 'consistency',
      startedAt: '2026-09-25T15:08:00Z', endedAt: '2026-09-25T15:09:00Z', outcome: 'failed', checked: 3, stale: [],
      written: [], refused: [], called: [], agentTurns: 1, summary: '', trigger: 'clock', leftAsIs: ['wiki/notes.md'],
      undone: [
        { path: 'wiki/plan.md', reason: 'not-draft', action: 'restored', copy: '.ontology-atlas/undone/undo/wiki/plan.md' },
        { path: 'wiki/theirs.md', reason: 'not-draft', action: 'left' },
      ] };
    renderPage(runner({ rounds: [round], ledger: ran(putBack) }));
    const summary = screen.getByTestId('automation-summary');
    expect(summary).toHaveTextContent([
      en.automations.undone.restored.replace('{page}', 'wiki/plan.md'),
      en.library.rounds.ledger.undoneReason.notDraft,
      en.library.rounds.ledger.undoneCopy.replace('{copy}', '.ontology-atlas/undone/undo/wiki/plan.md'),
    ].join(' '));
    expect(summary).toHaveTextContent(`${en.automations.leftAsIs.replace('{page}', 'wiki/theirs.md')} ${en.library.rounds.ledger.undoneReason.notDraft}`);
    expect(summary).not.toHaveTextContent(en.automations.failedNoResult);
    expect(screen.getByTestId('round-ledger-left-as-is')).toHaveTextContent('wiki/notes.md');
  });

  it('says on the row when a run could not be written, and which file refused it', () => {
    search = 'kind=documents';
    const round: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    const unrecorded = new Map([['docs', { endedAt: '2026-09-25T15:08:01Z', outcome: 'stale' as const, files: ['.ontology-atlas/rounds-ledger.jsonl'] }]]);
    renderPage(runner({ rounds: [round], unrecorded }));
    expect(screen.getByTestId('automation-docs')).toHaveTextContent(en.automations.outcome.stale);
    expect(screen.getByTestId('automation-docs')).toHaveTextContent(en.automations.unrecorded.short);
    expect(screen.getByTestId('automations-unrecorded')).toHaveTextContent('.ontology-atlas/rounds-ledger.jsonl');
  });

  it('edits an ontology review in place and keeps this Mac allowing it when the edit does not widen it', async () => {
    const review: RoundRecord = { id: 'rev', kind: 'ontology', name: 'Source gaps', enabled: true, query: 'source binding gaps',
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', lastPassAt: '2026-09-21T06:00:00Z', nextDueAt: '2026-09-21T12:00:00Z' };
    const value = runner({ rounds: [review] });
    renderPage(value);
    chooseFromRowMenu('rev', 'automations-edit');
    expect(screen.getByRole('heading', { name: en.automations.builder.editTitle.replace('{name}', 'Source gaps') })).toBeInTheDocument();
    expect(screen.getByTestId('automation-name')).toHaveValue('Source gaps');
    expect(screen.getByTestId('automation-focus')).toHaveValue('source binding gaps');
    fireEvent.change(screen.getByTestId('automation-name'), { target: { value: 'Relation evidence' } });
    expect(screen.getByTestId('automation-save')).toHaveTextContent(en.automations.saveChanges);
    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(value.update).toHaveBeenCalledTimes(1));
    expect(value.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'rev', name: 'Relation evidence', createdAt: review.createdAt, lastPassAt: review.lastPassAt, cadence: { every: '6h' } }));
    expect(value.save).not.toHaveBeenCalled();
  });

  it('asks this Mac again when an edit makes a review run more often', () => {
    const review: RoundRecord = { id: 'rev', kind: 'ontology', name: 'Source gaps', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T12:00:00Z' };
    renderPage(runner({ rounds: [review] }));
    chooseFromRowMenu('rev', 'automations-edit');
    fireEvent.click(screen.getByTestId('automation-block-when'));
    fireEvent.click(screen.getByRole('radio', { name: 'Minutes' }));
    expect(screen.getByTestId('automation-save')).toHaveTextContent(en.automations.allowAndSave);
    expect(screen.getByTestId('automation-widens')).toHaveTextContent(en.automations.editWidens);
  });

  it('names the step a running pass is on', () => {
    const round: RoundRecord = { id: 'live', kind: 'ontology', name: 'Live review', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T06:00:00Z' };
    renderPage(runner({ rounds: [round], running: { roundId: 'live', roundName: 'Live review', startedAt: '2026-09-25T10:00:00Z', phase: 'agent' } }));
    expect(screen.getByTestId('automation-live')).toHaveTextContent(`${en.automations.state.running} · ${en.library.rounds.ledger.phaseAgent}`);
  });

  it('gives a review that had no agent the way to the Agents screen it names', () => {
    const round: RoundRecord = { id: 'review', kind: 'ontology', name: 'Ontology refinement', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T06:00:00Z' };
    const entry: RoundPassEntry = { id: 'no-agent', roundId: round.id, roundName: round.name, kind: 'ontology',
      startedAt: '2026-09-25T10:00:00Z', endedAt: '2026-09-25T10:00:00Z', outcome: 'failed', checked: 0, stale: [],
      written: [], refused: [], called: [], agentTurns: 0, summary: '', trigger: 'manual', note: 'no-agent' };
    renderPage(runner({ rounds: [round], ledger: ran(entry) }));
    expect(within(screen.getByTestId('automations-last-run')).getByRole('link', { name: en.automations.openAgents }))
      .toHaveAttribute('href', '/agents/');
  });

  it('selects a row without unfolding it, and its own actions neither select it nor act on another row', () => {
    const first: RoundRecord = { id: 'first', kind: 'ontology', name: 'First review', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const second: RoundRecord = { ...first, id: 'second', name: 'Second review', enabled: false };
    const value = runner({ rounds: [first, second] });
    renderPage(value);
    const list = screen.getByTestId('automations-list-panel');
    const firstRow = screen.getByTestId('automation-first');
    const secondRow = screen.getByTestId('automation-second');
    expect(list.querySelectorAll('[aria-expanded]')).toHaveLength(0);
    expect(firstRow).toHaveAttribute('aria-selected', 'false');
    expect(secondRow).toHaveTextContent(en.automations.noNextRun);

    fireEvent.click(secondRow);
    expect(secondRow).toHaveAttribute('aria-selected', 'true');
    expect(list.querySelectorAll('[aria-expanded]')).toHaveLength(0);

    fireEvent.click(within(firstRow).getByRole('button', { name: en.automations.runNow }));
    expect(value.runNow).toHaveBeenCalledWith('first');
    expect(secondRow).toHaveAttribute('aria-selected', 'true');
    chooseFromRowMenu('second', 'automations-toggle');
    expect(value.setEnabled).toHaveBeenCalledWith('second', true);
    expect(firstRow).toHaveAttribute('aria-selected', 'false');
  });

  it('lists every run of the lane newest first under its schedule name, a page at a time', () => {
    const round: RoundRecord = { id: 'history', kind: 'ontology', name: 'History', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const entry: RoundPassEntry = { id: 'run-0', roundId: round.id, roundName: round.name,
      kind: 'ontology', startedAt: '2026-09-20T08:00:00Z', endedAt: '2026-09-20T08:01:00Z',
      outcome: 'reviewed', checked: 0, stale: [], written: [], refused: [], called: [], agentTurns: 1,
      summary: 'Finding 0', trigger: 'clock' };
    const ledger = Array.from({ length: 12 }, (_, index) => ({ ...entry, id: `run-${index}`, summary: `Finding ${index}` }));
    renderPage(runner({ rounds: [round], ledger: ran(...ledger) }));
    const history = screen.getByTestId('automations-history');
    const runs = within(history).getAllByRole('listitem');
    expect(runs).toHaveLength(10);
    expect(runs[0]).toHaveTextContent('Finding 11');
    expect(runs[0]).toHaveTextContent('History');
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more runs' }));
    expect(within(history).getAllByRole('listitem')).toHaveLength(12);
    expect(screen.queryByTestId('automations-history-more')).toBeNull();
  });

  it('keeps the runs of the last schedule on screen after it is removed', () => {
    const entry: RoundPassEntry = { id: 'run-0', roundId: 'gone', roundName: 'Removed since',
      kind: 'ontology', startedAt: '2026-09-20T08:00:00Z', endedAt: '2026-09-20T08:01:00Z',
      outcome: 'reviewed', checked: 0, stale: [], written: [], refused: [], called: [], agentTurns: 1,
      summary: 'Finding 0', trigger: 'clock' };
    renderPage(runner({ rounds: [], ledger: ran(entry) }));
    expect(document.querySelector('[data-placement]')).toHaveAttribute('data-placement', 'stage');
    expect(within(screen.getByTestId('automations-history')).getByRole('listitem')).toHaveTextContent('Removed since');
  });

  it('says why a document pass redrafted nothing, in the sentence the Library ledger uses', () => {
    search = 'kind=documents';
    const round: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'redraft',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    const entry: RoundPassEntry = { id: 'no-agent', roundId: round.id, roundName: round.name, kind: 'consistency',
      startedAt: '2026-09-25T15:08:00Z', endedAt: '2026-09-25T15:08:01Z', outcome: 'stale', checked: 4, stale: ['wiki/budget'],
      written: [], refused: [], called: [], agentTurns: 0, summary: '', trigger: 'manual', note: 'no-agent' };
    renderPage(runner({ rounds: [round], ledger: ran(entry) }));
    expect(screen.getByTestId('automation-summary')).toHaveTextContent('A source changed, so 1 page needs another look');
    expect(screen.getByTestId('round-ledger-pass-no-agent')).toHaveTextContent(en.library.rounds.ledger.noAgent);
  });

  describe('what a source check found', () => {
    const round: RoundRecord = { id: 'r', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    const found = pass({ id: 'found', outcome: 'stale', checked: 13, stale: ['wiki/refunds', 'wiki/shipping'],
      changedSources: [{ path: 'sources/terms.md', pages: ['wiki/refunds', 'wiki/shipping'] }] });
    const hrefOf = (name: string | RegExp) => decodeURIComponent(screen.getByRole('link', { name }).getAttribute('href')!);

    it('leads with the changed source, opens it and its pages in the Wiki, and offers to write them again', () => {
      search = 'kind=documents';
      renderPage(runner({ rounds: [round], ledger: ran(found) }));
      expect(screen.getByTestId('automation-summary')).toHaveTextContent('2 pages · terms.md changed');
      expect(screen.getByTestId('automation-summary')).toHaveAttribute('title', 'terms.md changed, so 2 pages need another look');
      expect(screen.getByTestId('round-ledger-cause')).toHaveTextContent('terms.md changed, so 2 pages need another look');
      expect(hrefOf('Open terms.md in Sources')).toBe('/library/?tab=sources&source=sources/terms.md');
      expect(hrefOf('Open refunds in Wiki')).toBe('/library/?tab=wiki&page=wiki/refunds');
      expect(hrefOf(en.library.rounds.ledger.writeAgain)).toBe('/library/?tab=sources');
    });

    it('groups the pages under each source when several changed, and asks only for what the newest run found', () => {
      search = 'kind=documents';
      const several = pass({ id: 'several', outcome: 'stale', endedAt: '2026-09-25T14:00:00Z', stale: ['wiki/refunds', 'wiki/shipping'],
        changedSources: [{ path: 'sources/terms.md', pages: ['wiki/refunds'] }, { path: 'sources/rates.csv', pages: ['wiki/refunds', 'wiki/shipping'] }] });
      renderPage(runner({ rounds: [round], ledger: ran(several, pass({ id: 'later' })) }));
      expect(screen.getByTestId('round-ledger-cause')).toHaveTextContent('2 sources changed, so 2 pages need another look');
      const groups = screen.getAllByTestId('round-ledger-source-group');
      expect(groups.map((group) => within(group).getAllByRole('link').map((link) => link.textContent)))
        .toEqual([['terms.md', 'refunds'], ['rates.csv', 'refunds', 'shipping']]);
      expect(screen.queryByTestId('round-ledger-write-again')).toBeNull();
    });

    it('lists the pages a run wrote again apart from the ones still waiting', () => {
      search = 'kind=documents';
      renderPage(runner({ rounds: [round], ledger: ran({ ...found, outcome: 'redrafted', written: ['wiki/refunds.md', 'wiki/shipping.md'] }) }));
      expect(screen.getByTestId('round-ledger-cause')).toHaveTextContent('terms.md changed');
      expect(screen.getByTestId('round-ledger-cause')).not.toHaveTextContent('another look');
      expect(screen.queryByTestId('round-ledger-write-again')).toBeNull();
      expect(screen.getAllByRole('link', { name: /in Wiki$/ })).toHaveLength(2);
    });
  });

  it.each([['no page', { checked: 0, places: ['notes'] }], ['saved answers alone, as older runs counted them', { checked: 2, places: ['wiki/answers'] }]])(
    'says nothing was checked, not that nothing changed, after a source check of %s', (_what, facts) => {
      search = 'kind=documents';
      const round: RoundRecord = { id: 'r', kind: 'consistency', name: 'Answers', enabled: true, onStale: 'mark',
        cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
      renderPage(runner({ rounds: [round], ledger: ran(pass({ id: 'none', ...facts })) }));
      expect(screen.getByTestId('automation-r')).toHaveTextContent(en.automations.outcome.nothing);
      expect(screen.getByTestId('automation-summary')).toHaveTextContent(en.library.rounds.ledger.nothingToCheck);
      expect(screen.getByTestId('round-ledger-pass-none')).toHaveTextContent(en.library.rounds.ledger.nothingToCheck);
    });

  describe('the lane an address without one opens', () => {
    const folder = (shape: { map: boolean; wiki: boolean; sources?: boolean }) => ({ manifest: { docs: [], contents: { shape } } });

    it.each([[{ map: false, wiki: true }, 'documents'], [{ map: true, wiki: true }, 'ontology'], [{ map: false, wiki: false, sources: true }, 'documents'], [{ map: false, wiki: false }, 'ontology']] as const)(
      'a folder that holds %o opens on %s', (shape, lane) => {
        mocks.vault = folder(shape);
        renderPage();
        expect(screen.getByTestId('automations')).toHaveAttribute('data-automations-lane', lane);
      });

    it('keeps the tab the person chose for the folder on coming back', () => {
      mocks.vault = { ...folder({ map: false, wiki: true }), handle: { name: 'shop' } };
      const first = renderPage();
      fireEvent.click(screen.getByTestId('automations-tab-ontology'));
      first.unmount();
      renderPage();
      expect(screen.getByTestId('automations')).toHaveAttribute('data-automations-lane', 'ontology');
    });
  });

  it('leads a review that never ran with the reason, and never with a sentence claiming it finished', () => {
    const round: RoundRecord = { id: 'review', kind: 'ontology', name: 'Ontology refinement', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T06:00:00Z' };
    const base: RoundPassEntry = { id: 'stopped', roundId: round.id, roundName: round.name, kind: 'ontology',
      startedAt: '2026-09-25T10:00:00Z', endedAt: '2026-09-25T10:00:30Z', outcome: 'failed', checked: 0, stale: [],
      written: [], refused: [], called: [], agentTurns: 1, summary: '', trigger: 'manual', note: 'stopped' };
    const ledger: RoundPassEntry[] = [
      base,
      { ...base, id: 'turn-failed', note: undefined, endedAt: '2026-09-25T12:00:00Z' },
      { ...base, id: 'no-agent', note: 'no-agent', agentTurns: 0, endedAt: '2026-09-25T14:00:00Z' },
    ];
    renderPage(runner({ rounds: [round], ledger: ran(...ledger) }));
    expect(screen.getByTestId('automation-summary')).toHaveTextContent(en.automations.noAgentShort);
    const last = screen.getByTestId('automations-last-run');
    expect(last).toHaveTextContent(en.automations.noAgentReview);
    expect(last).not.toHaveTextContent(en.automations.noSummary);
    const history = screen.getByTestId('automations-history');
    expect(within(history).getByText(en.automations.failedNoResult)).toBeInTheDocument();
    expect(within(history).getByText(en.automations.runStopped)).toHaveAttribute('data-run-note', 'stopped');
    expect(history).not.toHaveTextContent('completed');
  });

  it('holds a round the folder switched on until this Mac allows it, with everything it would do written out', () => {
    search = 'kind=documents';
    const round: RoundRecord = { id: 'shared', kind: 'service', name: 'Confluence', enabled: true,
      cadence: { daily: '07:30', weekdaysOnly: true }, limit: 20,
      places: [{ kind: 'vault', paths: [] }, { kind: 'service', connectorId: 'c1', connectorName: 'confluence', location: 'ENG', query: 'pages changed today' }],
      createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T07:30:00Z' };
    const value = runner({ rounds: [round], notAllowedHere: new Set(['shared']) });
    renderPage(value);

    const row = screen.getByTestId('automation-shared');
    expect(row).toHaveTextContent(en.automations.allowHere.state);
    expect(row).toHaveTextContent(en.automations.allowHere.noNextRun);
    const strip = screen.getByTestId('automation-allow-here');
    expect(strip).toHaveTextContent(en.automations.allowHere.waiting);
    expect(strip.closest('[role="row"]')?.previousElementSibling).toBe(row);
    const line = screen.getByTestId('automation-allow-here-line');
    expect(line).toHaveTextContent('confluence · ENG');
    expect(line).toHaveTextContent('looks for “pages changed today”');
    expect(line).toHaveTextContent('at most 20 new documents per run');
    const runNow = within(row).getByRole('button', { name: en.automations.runNow });
    expect(runNow).toBeDisabled();
    expect(runNow).toHaveAccessibleDescription(en.automations.allowHere.waiting);

    fireEvent.click(screen.getByTestId('automation-allow-here-button'));
    expect(value.allow).toHaveBeenCalledWith('shared');
  });

  it.each([true, false])('asks again for a recheck Atlas does more in, and offers no press for one the folder brought (%s)', (wasAllowed) => {
    const round: RoundRecord = { id: 'nightly', kind: 'recheck', name: 'Recheck', enabled: true, limit: 10,
      cadence: { daily: '03:00', weekdaysOnly: false }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T03:00:00Z' };
    const value = runner({ rounds: [round], notAllowedHere: new Set(['nightly']), changedSinceAllowed: new Set(wasAllowed ? ['nightly'] : []) });
    renderPage(value);
    if (!wasAllowed) {
      expect(screen.getByTestId('automation-recheck-off-here')).toHaveTextContent(en.automations.recheck.offHere);
      expect(screen.queryByTestId('automation-allow-here-button')).not.toBeInTheDocument();
      return;
    }
    const strip = screen.getByTestId('automation-allow-here');
    expect(strip).toHaveTextContent(en.automations.allowHere.recheckChanged);
    expect(strip).toHaveTextContent(en.automations.allowHere.recheckDoes);
    expect(screen.getByTestId('automation-allow-here-line')).toHaveTextContent('at most 10 concepts per run');
    fireEvent.click(screen.getByTestId('automation-allow-here-button'));
    expect(value.allow).toHaveBeenCalledWith('nightly');
  });

  it('requires confirmation to remove the selected schedule and reports failed changes', async () => {
    const round: RoundRecord = { id: 'confirmed', kind: 'ontology', name: 'Confirm me', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T14:00:00Z' };
    const value = runner({ rounds: [round], remove: vi.fn(async () => false) });
    renderPage(value);
    chooseFromRowMenu('confirmed', 'automations-remove');
    expect(value.remove).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: en.automations.cancel })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: en.automations.cancel }));
    expect(screen.queryByTestId('automations-confirm-remove')).not.toBeInTheDocument();
    expect(screen.getByTestId('automations-row-menu')).toHaveFocus();
    expect(value.remove).not.toHaveBeenCalled();
    chooseFromRowMenu('confirmed', 'automations-remove');
    fireEvent.click(screen.getByTestId('automations-confirm-remove'));
    await waitFor(() => expect(value.remove).toHaveBeenCalledWith(round.id));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.automations.changeFailed);
  });

});
