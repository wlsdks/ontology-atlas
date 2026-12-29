import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FixDeletion } from '@/features/workarounds-fix';
import type { FixWorktreeLoss } from '@/shared/contract/workarounds';
import { type FixRecord, type FixVerdict } from '@/shared/lib/workarounds';

import type { FixRunView } from '../model/lens-model';
import {
  calmReport,
  countingReport,
  fixRecord,
  fixRun,
  fixedVerdict,
  LIBRARY_PLACE,
  manyReport,
  noLanguageReport,
  noRepositoryReport,
  mergedReport,
  noneReport,
  shortReport,
} from '../model/lens.fixture';
import { byRank, kindTotals } from '../model/lens-model';
import { REPLAY_WEEK_MS } from '../model/use-week-replay';
import { WorkaroundsLens, type WorkaroundsLensProps } from './WorkaroundsLens';

// Every string is its catalogue key, so a test reads which States row rendered; the values each
// key was given are kept for a test that reads them.
const translated = vi.hoisted(() => ({ values: new Map<string, Record<string, unknown>>() }));
vi.mock('use-intl', () => ({
  useTranslations: () =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) => {
        if (values) translated.values.set(key, values);
        return key;
      },
      {
        rich: (key: string, values: Record<string, unknown>) => {
          translated.values.set(key, values);
          return key;
        },
        has: (key: string) => !key.startsWith('no-words'), raw: (key: string) => key,
      },
    ),
  useFormatter: () => ({ number: (value: number) => String(value), dateTime: (value: Date) => value.toISOString().slice(0, 10) }),
}));

const motion = vi.hoisted(() => ({ reduce: false }));
vi.mock('@/shared/lib/render-timing/use-prefers-reduced-motion', () => ({ usePrefersReducedMotion: () => motion.reduce }));

function renderLens(overrides: Partial<WorkaroundsLensProps> = {}) {
  const props: WorkaroundsLensProps = {
    report: manyReport,
    progress: null,
    selectedPlaceId: null,
    onSelect: vi.fn(),
    fixes: [],
    runs: [],
    onFix: vi.fn(),
    fixWaitsFor: null,
    onSendBack: vi.fn(),
    deletions: {},
    onAskToDelete: vi.fn(),
    onDelete: vi.fn(),
    onKeep: vi.fn(),
    onPutOnMap: vi.fn(),
    onBack: vi.fn(),
    onSetUpAgent: vi.fn(),
    onOpenAgents: vi.fn(),
    onStop: vi.fn(),
    onSeeChange: vi.fn(),
    onCheckAgain: vi.fn(),
    onShowFix: vi.fn(),
    agentReady: true,
    agent: { name: 'Claude Code', provider: 'Anthropic' },
    conceptName: (id) => id,
    ...overrides,
  };
  render(<WorkaroundsLens {...props} />);
  return props;
}

function withFix(fix: Partial<FixRecord> | null, run?: Partial<FixRunView>) {
  return renderLens({
    selectedPlaceId: LIBRARY_PLACE,
    fixes: fix ? [fixRecord(fix)] : [],
    runs: run ? [fixRun(run)] : [],
  });
}

const shown = (key: string) => expect(screen.getByText(key)).toBeTruthy();
const selectedWeek = () => screen.getAllByTestId('workarounds-week').findIndex((cell) => cell.getAttribute('aria-pressed') === 'true');

beforeEach(() => {
  translated.values.clear();
  motion.reduce = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('WorkaroundsLens states', () => {
  it.each([
    ['not in a Git repository', noRepositoryReport, 'empty.noRepository'],
    ['no TypeScript or JavaScript', noLanguageReport, 'empty.noLanguage'],
  ])('%s: says why and closes, with no strip', (_, report, key) => {
    const props = renderLens({ report });
    shown(key);
    fireEvent.click(screen.getByRole('button', { name: 'controls.close' }));
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('workarounds-strip')).toBeNull();
  });

  it('tells two concepts apart whose code shares one folder when the map gives no title', () => {
    const [first, second] = manyReport.places.filter((place) => place.conceptId !== null);
    const places = [
      { ...first!, id: 'concept:capabilities/checkout' as const, conceptId: 'capabilities/checkout', folder: 'src' },
      { ...second!, id: 'concept:capabilities/refund' as const, conceptId: 'capabilities/refund', folder: 'src' },
    ];
    renderLens({ report: { ...manyReport, places }, conceptName: () => undefined });
    expect(screen.queryByText('src')).toBeNull();
    shown('capabilities/checkout');
    shown('capabilities/refund');
  });

  it('counting: names the week while the weeks still arrive, and offers no replay yet', () => {
    renderLens({ report: countingReport, progress: { kind: 'week', index: 5, week: countingReport.weeks[4]! } });
    expect(translated.values.get('counting')).toEqual({ week: 5 });
    expect(screen.getAllByTestId('workarounds-week')).toHaveLength(5);
    expect(screen.queryByText('strip.replay')).toBeNull();
  });

  it('counting before the working tree is counted: the counting line alone', () => {
    renderLens({ report: null, progress: null });
    shown('counting');
    expect(screen.queryByTestId('workarounds-row')).toBeNull();
  });

  it('no workarounds: the total and how many files were counted, and nothing else in the list', () => {
    renderLens({ report: noneReport });
    within(screen.getByTestId('workarounds-total')).getByText('filesCounted');
    for (const part of ['workarounds-kinds', 'workarounds-list', 'workarounds-how']) expect(screen.queryByTestId(part)).toBeNull();
  });

  it('few after a fall: only the counted places rank, and the large strip headlines the fall with a reason to come back', () => {
    renderLens({ report: calmReport });
    expect(screen.getAllByTestId('workarounds-row').map((row) => row.dataset.rank)).toEqual(['1', '2']);
    expect(screen.getByTestId('workarounds-strip').dataset.size).toBe('large');
    expect(screen.getByTestId('workarounds-strip-headline').textContent).toBe('calmHeadline');
    shown('calmWatch');
    expect(translated.values.get('total')).toMatchObject({ count: calmReport.total });
  });

  it('some or many: five ranked rows, off-map ones among them, the total and the strip along the bottom', () => {
    renderLens();
    shown('listTitle');
    expect(screen.getAllByTestId('workarounds-row').map((row) => row.dataset.place)).toEqual(
      manyReport.places.filter((place) => place.rank !== null).map((place) => place.id),
    );
    expect(screen.getAllByText(/notOnMap/)).toHaveLength(2);
    within(screen.getByTestId('workarounds-total')).getByText('totalSince');
    expect(screen.getByTestId('workarounds-strip').dataset.size).toBe('compact');
  });

  it('compares the total and a place over the same weeks as the chip', () => {
    renderLens({ selectedPlaceId: LIBRARY_PLACE });
    expect(screen.getByTestId('workarounds-total-change')).toHaveTextContent('totalSince');
    expect(screen.getByTestId('workarounds-inspector-change')).toHaveTextContent('totalSince');
    expect(translated.values.get('totalSince')?.weeks).toBe(8);
  });

  it('shares the counted code out by kind, each with its own words, and drops the kinds in a past week', () => {
    renderLens();
    const kinds = screen.getAllByTestId('workarounds-kind').map((row) => row.dataset.kind);
    expect(kinds).toEqual(kindTotals(manyReport).map(({ kind }) => kind));
    fireEvent.click(screen.getAllByTestId('workarounds-week')[0]!);
    expect(screen.queryByTestId('workarounds-kinds')).toBeNull();
  });

  it('some files unreadable and a short history: both are said', () => {
    renderLens({ report: shortReport });
    shown('empty.unreadable');
    expect(screen.getByText(/strip\.shortHistory/)).toBeTruthy();
  });

  it('an off-map place: why it matters, and the press that puts it on the map', () => {
    const props = renderLens({ selectedPlaceId: 'folder:src/views/change-briefing' });
    const inspector = within(screen.getByTestId('workarounds-inspector'));
    inspector.getByText('offMapHint');
    inspector.getByText('putOnMapScope');
    fireEvent.click(inspector.getByText('putOnMap'));
    expect(props.onPutOnMap).toHaveBeenCalledWith('src/views/change-briefing');
  });

  it('a pressed fix that waits says for what, and cannot be pressed again', () => {
    renderLens({ selectedPlaceId: LIBRARY_PLACE, fixWaitsFor: 'commit' });
    expect(screen.getByTestId('workarounds-fix-press')).toBeDisabled();
    expect(screen.getByText('turnWait')).toBeTruthy();
    expect(translated.values.get('turnWait')).toEqual({ behind: 'commit' });
  });

  it('a mapped place: count, most copied shapes with a real line, files, what counts, and the fix press', () => {
    const props = renderLens({ selectedPlaceId: LIBRARY_PLACE });
    expect(screen.getByTestId('workarounds-fix-press')).toBeTruthy();
    const inspector = within(screen.getByTestId('workarounds-inspector'));
    inspector.getByText('mostCopied');
    inspector.getByText('queueMicrotask(() => setDrawn(true));');
    inspector.getByText('files');
    inspector.getByText('countsWhen');
    inspector.getByText('fixScope');
    fireEvent.click(inspector.getByText('fix'));
    expect(props.onFix).toHaveBeenCalledWith(LIBRARY_PLACE, 'stateLater');
  });

  it('the fix press always says what leaves the computer, on the branch the report names', () => {
    const report = structuredClone(manyReport);
    const library = report.places.find((place) => place.id === LIBRARY_PLACE)!;
    library.shapes[0]!.fixBranch = 'atlas/fix-stateLater-named-by-rust';
    renderLens({ report, selectedPlaceId: LIBRARY_PLACE });
    shown('fixScope');
    expect(translated.values.get('fixScope')).toMatchObject({ branch: 'atlas/fix-stateLater-named-by-rust' });
  });

  it('no agent ready: says what fixing needs and opens the agents', () => {
    const props = renderLens({ selectedPlaceId: LIBRARY_PLACE, agentReady: false, agent: null });
    shown('fixNeedsAgent');
    expect(screen.queryByText('fix')).toBeNull();
    fireEvent.click(screen.getByText('setUpAgent'));
    expect(props.onSetUpAgent).toHaveBeenCalledOnce();
  });

  it('a fix this Atlas is starting: says so instead of the press', () => {
    renderLens({ selectedPlaceId: LIBRARY_PLACE, fixes: [fixRecord({ state: 'starting' })] });
    shown('fixAlreadyRunning');
    expect(screen.queryByText('fix')).toBeNull();
  });

  it('a fix nobody is at work on: never says that it runs, and offers Check again and Discard', () => {
    const props = renderLens({ selectedPlaceId: LIBRARY_PLACE, fixes: [fixRecord()] });
    expect(screen.queryByText('fixAlreadyRunning')).toBeNull();
    shown('result.notRun');
    fireEvent.click(screen.getByText('result.checkAgain'));
    expect(props.onCheckAgain).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
    fireEvent.click(screen.getByText('result.discard'));
    expect(props.onAskToDelete).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
  });

  it.each([
    { phase: 'stopped' },
    { phase: 'result', verdict: fixedVerdict },
    { phase: 'result', verdict: { kind: 'noCheck' } },
    { phase: 'result', verdict: { kind: 'notRun', reason: 'noReport' } },
  ] satisfies Partial<FixRunView>[])('a fix that is over opens its conversation, while this app session holds one: %o', (run) => {
    const props = withFix({}, { ...run, hasConversation: true });
    fireEvent.click(screen.getByTestId('workarounds-open-conversation'));
    expect(props.onShowFix).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
    cleanup();
    withFix({}, run);
    expect(screen.queryByTestId('workarounds-open-conversation')).toBeNull();
  });

  it.each(['working', 'checking'] as const)('a fix that is %s can be opened and stopped', (phase) => {
    const props = withFix({}, { phase });
    fireEvent.click(screen.getByText('showRunningFix'));
    expect(props.onShowFix).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
    fireEvent.click(screen.getByText('run.stop'));
    expect(props.onStop).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
  });

  it('failed to start since no commit holds the workarounds: says that, and blames no worktree', () => {
    withFix(null, { phase: 'startFailed', branch: '', reason: 'nothing-to-fix' });
    shown('result.nothingToFix');
    expect(screen.queryByText('result.startFailed')).toBeNull();
  });

  it('once a fix exists its run leads the inspector and the explanation before the press goes', () => {
    withFix({}, { phase: 'working' });
    const inspector = screen.getByTestId('workarounds-inspector');
    expect(within(inspector).queryByText('countsWhen')).toBeNull();
    const zones = [...inspector.querySelectorAll('[data-testid]')].map((node) => node.getAttribute('data-testid'));
    expect(zones.indexOf('workarounds-fix-zone')).toBeLessThan(zones.indexOf('workarounds-shape'));
  });

  it('agent working: the run, the meanwhile line and Stop', () => {
    withFix({}, { phase: 'working' });
    shown('run.working');
    shown('run.meanwhile');
  });

  it('checking: names the check run on the old code, then the new', () => {
    withFix({}, { phase: 'checking', check: 'LibraryGrid.test.tsx' });
    shown('run.checking');
  });

  it('a fix whose commit left settings out names them in one line, while checking and after', () => {
    withFix({}, { phase: 'checking', check: 'LibraryGrid.test.tsx', leftOut: ['.claude/settings.json', '.mcp.json'] });
    shown('leftOut');
    expect(translated.values.get('leftOut')).toEqual({ paths: '.claude/settings.json, .mcp.json' });
    cleanup();
    withFix({}, { phase: 'result', verdict: { kind: 'noCheck' }, leftOut: ['.codex/config.toml'] });
    expect(screen.getAllByTestId('workarounds-left-out')).toHaveLength(1);
    cleanup();
    withFix({}, { phase: 'checking', check: 'LibraryGrid.test.tsx' });
    expect(screen.queryByTestId('workarounds-left-out')).toBeNull();
  });

  it('fixed, waiting to merge: before and after, the fixed lines struck in place, the check, the branch, and this week outlined', () => {
    const props = withFix({ verdict: fixedVerdict });
    shown('result.fixed');
    shown('result.beforeAfter');
    const stateLater = screen.getAllByTestId('workarounds-shape').find((row) => row.dataset.shape === 'stateLater')!;
    within(stateLater).getByText(/shapeGone/);
    expect(within(stateLater).getByText('queueMicrotask(() => setDrawn(true));').className).toContain('line-through');
    const swallowed = screen.getAllByTestId('workarounds-shape').find((row) => row.dataset.shape === 'swallowed')!;
    expect(within(swallowed).queryByText(/shapeGone/)).toBeNull();
    shown('result.checkHeld');
    shown('result.waitingMerge');
    expect(screen.getByText(/strip\.fixed/)).toBeTruthy();
    expect(screen.getByTestId('workarounds-week-fixed')).toBeTruthy();
    fireEvent.click(screen.getByText('result.seeChange'));
    expect(props.onSeeChange).toHaveBeenCalledOnce();
  });

  it.each<[string, FixVerdict]>([
    ['result.noCheck', { kind: 'noCheck' }],
    ['result.nothingRemoved', { kind: 'nothingRemoved' }],
    ['result.checkFailsNew', { kind: 'checkFailsNew', check: 'LibraryGrid.test.tsx' }],
    ['result.checkPassesOld', { kind: 'checkPassesOld', check: 'LibraryGrid.test.tsx' }],
    ['result.newWorkaround', { kind: 'newWorkaround', count: 2, first: { shape: 'focusLater', file: 'a.ts', line: 1, text: 'x' } }],
  ])('not counted (%s): nothing counts, and the sentence goes back to the same agent', (key, verdict) => {
    const props = withFix({ verdict });
    shown(key);
    expect(screen.queryByText(/strip\.fixed/)).toBeNull();
    expect(screen.queryByTestId('workarounds-week-fixed')).toBeNull();
    shown('result.discard');
    fireEvent.click(screen.getByText('result.sendBack'));
    expect(props.onSendBack).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace', key);
  });

  it('says under the verdict that nothing was sent back when Atlas could not write the task again', () => {
    withFix(null, { phase: 'result', verdict: { kind: 'nothingRemoved' }, isTaskLost: true });
    shown('result.taskLost');
    shown('result.sendBack');
    shown('result.discard');
  });

  it.each(['restarted', 'noReport', 'failedToRun'] as const)('check not run (%s): the reason and Check again', (reason) => {
    const props = withFix({ verdict: { kind: 'notRun', reason } });
    shown('result.notRun');
    shown('result.discard');
    fireEvent.click(screen.getByText('result.checkAgain'));
    expect(props.onCheckAgain).toHaveBeenCalledOnce();
  });

  it('stopped: the branch keeps what changed, which can be seen or discarded', () => {
    withFix({}, { phase: 'stopped' });
    shown('result.stopped');
    shown('result.seeChange');
    shown('result.discard');
  });

  it('failed to start: the reason and Open Agent setup, with no record left', () => {
    const props = withFix(null, { phase: 'startFailed', branch: '', reason: 'offline' });
    shown('result.startFailed');
    shown('offline');
    fireEvent.click(screen.getByText('result.openAgents'));
    expect(props.onOpenAgents).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText('fix'));
    expect(props.onFix).toHaveBeenCalledWith(LIBRARY_PLACE, 'stateLater');
  });

  it('failed to start over a file the repository filters: its own sentence with the file, not a code', () => {
    withFix(null, { phase: 'startFailed', branch: '', reason: 'git-repository-filter: a.key' });
    expect(screen.getByTestId('workarounds-run-start-failed').textContent).toContain('git-repository-filter (a.key)');
    expect(screen.queryByText('result.startFailed')).toBeNull();
  });

  it('failed to start over settings nobody could check: its own sentence, with nothing after it', () => {
    withFix(null, { phase: 'startFailed', branch: '', reason: 'git-conditional-settings' });
    expect(screen.getByTestId('workarounds-run-start-failed').textContent).toContain('git-conditional-settings');
    expect(screen.queryByText('result.startFailed')).toBeNull();
  });

  it('merged: the settled count everywhere, fewer this week, and removing the worktree is a press of its own', () => {
    const props = renderLens({ report: mergedReport, selectedPlaceId: LIBRARY_PLACE, fixes: [fixRecord({ state: 'merged', verdict: fixedVerdict })] });
    expect(screen.getByTestId('workarounds-inspector-count').textContent).toBe('9');
    expect(screen.getAllByTestId('workarounds-week').at(-1)!.getAttribute('aria-label')).toBe('strip.week');
    expect(translated.values.get('total')).toMatchObject({ count: mergedReport.total });
    expect(screen.getAllByText(/result\.merged/).length).toBe(2);
    fireEvent.click(screen.getByText('result.removeWorktree'));
    expect(props.onAskToDelete).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
  });

  it('worktree moved or deleted: says so, offers to delete what is left, and the place can be fixed again', () => {
    const props = withFix({ state: 'worktreeGone' });
    shown('result.worktreeGone');
    fireEvent.click(screen.getByText('result.deleteRest'));
    expect(props.onAskToDelete).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
    fireEvent.click(screen.getByText('fix'));
    expect(props.onFix).toHaveBeenCalledWith(LIBRARY_PLACE, 'stateLater');
  });

  it('a start that stopped on the way: says so, offers to delete it, and the place can be fixed again', () => {
    const props = withFix({ state: 'startStopped' });
    shown('result.startStopped');
    expect(screen.queryByText('fixAlreadyRunning')).toBeNull();
    fireEvent.click(screen.getByText('result.deleteRest'));
    expect(props.onAskToDelete).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
    fireEvent.click(screen.getByText('fix'));
    expect(props.onFix).toHaveBeenCalledWith(LIBRARY_PLACE, 'stateLater');
  });

  it('shows the fix under way, then a merged one, before one of the same place that stopped', () => {
    const [stopped, merged, open] = (['startStopped', 'merged', 'open'] as const).map((state, n) => fixRecord({ state, fixId: `atlas/fix-${n}`, branch: `atlas/fix-${n}` }));
    renderLens({ selectedPlaceId: LIBRARY_PLACE, fixes: [stopped, merged, open] });
    shown('result.notRun');
    cleanup();
    renderLens({ selectedPlaceId: LIBRARY_PLACE, fixes: [stopped, merged] });
    expect(screen.getByTestId('workarounds-result-merged')).toBeInTheDocument();
    expect(screen.queryByText('result.startStopped')).toBeNull();
  });

  const FIX = 'atlas/fix-stateLater-library-workspace';
  const none = { paths: [], more: 0 };
  const nothing: FixWorktreeLoss = { stands: 'whole', worktree: '/w/fix', commits: [], moreCommits: 0, unnamedCommits: 0, uncommitted: none, leftOut: none, ignored: none, checked: none, deleted: 0 };
  const deleting = (deletion: FixDeletion, fix: Partial<FixRecord> | null = { verdict: fixedVerdict }, run?: Partial<FixRunView>) =>
    renderLens({ selectedPlaceId: LIBRARY_PLACE, fixes: fix ? [fixRecord(fix)] : [], runs: run ? [fixRun(run)] : [], deletions: { [FIX]: deletion } });

  it('discard only asks, and the question names each commit and file that is lost', () => {
    const props = withFix({ verdict: fixedVerdict });
    fireEvent.click(screen.getByTestId('workarounds-discard'));
    expect(props.onAskToDelete).toHaveBeenCalledWith(FIX);
    expect(props.onDelete).not.toHaveBeenCalled();
    cleanup();

    const asked = deleting({
      step: 'asking', isChanged: false,
      loss: {
        ...nothing,
        commits: [{ sha: '1234567890', subject: 'Keep the cart' }],
        uncommitted: { paths: ['src/cart.ts'], more: 3 },
        leftOut: { paths: ['.mcp.json'], more: 0 },
        ignored: { paths: ['notes/'], more: 0 },
        checked: { paths: ['src/cart.test.ts'], more: 0 },
        unnamedCommits: 2,
        deleted: 5,
      },
    });
    expect(translated.values.get('result.confirm.whole')).toEqual({ path: '/w/fix', branch: FIX });
    expect(within(screen.getByTestId('workarounds-loss')).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['1234567 Keep the cart', 'src/cart.ts', '.mcp.json', 'notes/', 'src/cart.test.ts']);
    expect(within(screen.getByTestId('workarounds-loss-counts')).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['commits', 'uncommitted', 'leftOut', 'ignored', 'checked', 'unnamedCommits'].map((of) => `result.loss.${of}`));
    shown('result.noWayBack');
    expect(translated.values.get('result.alreadyDeleted')).toEqual({ count: 5 });
    expect(translated.values.get('result.loss.uncommitted')).toEqual({ count: 4 });
    expect(translated.values.get('result.lossMore')).toEqual({ count: 3 });
    fireEvent.click(screen.getByText('cancel'));
    expect(asked.onKeep).toHaveBeenCalledWith(FIX);
    expect(asked.onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('result.confirmYes.whole'));
    expect(asked.onDelete).toHaveBeenCalledWith(FIX);
  });

  it.each(['half-deleted', 'half-started', 'left-over', 'branch-only'] as const)('the question about a %s fix says what is left', (stands) => {
    deleting({ step: 'asking', isChanged: true, loss: { ...nothing, stands } }, { state: 'worktreeGone' });
    shown(`result.confirm.${stands}`);
    shown(`result.confirmYes.${stands}`);
  });

  it('an agent that ended at once and whose question was closed: the worktree can still be deleted', () => {
    const run = fixRun({ phase: 'startFailed', reason: 'agent-exited' });
    const props = renderLens({ selectedPlaceId: LIBRARY_PLACE, fixes: [], runs: [run], deletions: {} });
    expect(screen.queryByText('result.deleting')).toBeNull();
    fireEvent.click(screen.getByText('result.discard'));
    expect(props.onAskToDelete).toHaveBeenCalledWith(run.branch);
  });

  it('a question with nothing to lose says so', () => {
    deleting({ step: 'asking', isChanged: false, loss: nothing }, { state: 'merged' });
    shown('result.nothingLost');
    expect(screen.queryByTestId('workarounds-loss')).toBeNull();
  });

  it('says that a deletion is under way, and offers no second one', () => {
    deleting({ step: 'deleting' });
    shown('result.deleting');
    expect(screen.queryByTestId('workarounds-discard')).toBeNull();
  });

  it('says why a worktree was kept, and offers to look again', () => {
    deleting({ step: 'refused', code: 'fix-operation-open' });
    shown('fix-operation-open');
    shown('result.discard');
    cleanup();
    deleting({ step: 'refused', code: 'no-words-for-it' });
    shown('result.notDeleted');
    cleanup();
    deleting({ step: 'unknown' });
    shown('result.deletionUnknown');
    shown('result.discard');
  });

  it('while it deletes, offers nothing else to do with the fix', () => {
    deleting({ step: 'deleting' });
    shown('result.deleting');
    expect(screen.queryByText('result.discard')).toBeNull();
    expect(screen.queryByText('result.seeChange')).toBeNull();
  });

  it('a branch Git kept is not told as a worktree that was lost', () => {
    deleting({ step: 'branchKept' }, { state: 'worktreeGone' });
    shown('result.branchKept');
    expect(screen.queryByText('result.worktreeGone')).toBeNull();
  });

  it('an agent that ended at once: says what became of the new worktree, and starts another only when it is gone', () => {
    const run = { phase: 'startFailed', reason: 'agent-exited' } as const;
    const cases: [FixDeletion, string, boolean][] = [
      [{ step: 'looking' }, 'result.deleting', false],
      [{ step: 'deleting' }, 'result.deleting', false],
      [{ step: 'deleted' }, 'result.emptyDeleted', true],
      [{ step: 'branchKept' }, 'result.branchKept', true],
      [{ step: 'holdsWork', loss: nothing }, 'result.worktreeStays', false],
      [{ step: 'refused', code: 'fix-still-changing' }, 'fix-still-changing', false],
      [{ step: 'unknown' }, 'result.deletionUnknown', false],
    ];
    for (const [deletion, says, startsAnother] of cases) {
      deleting(deletion, null, run);
      shown('result.agentExited');
      expect(screen.getByTestId('workarounds-run-start-failed').textContent).toContain(says);
      expect(screen.queryByText('fix') !== null, deletion.step).toBe(startsAnother);
      cleanup();
    }
  });
});

describe('WorkaroundsLens replay', () => {
  it('steps a week at a time and stops on any press', () => {
    vi.useFakeTimers();
    const onWeekShown = vi.fn();
    renderLens({ report: calmReport, onWeekShown });
    fireEvent.click(screen.getByText('strip.replay'));
    expect(selectedWeek()).toBe(0);
    shown('strip.stop');
    act(() => vi.advanceTimersByTime(REPLAY_WEEK_MS));
    expect(selectedWeek()).toBe(1);
    expect(onWeekShown).toHaveBeenLastCalledWith(calmReport.weeks[1]);
    fireEvent.pointerDown(document.body);
    act(() => vi.advanceTimersByTime(REPLAY_WEEK_MS * 5));
    expect(selectedWeek()).toBe(1);
    shown('strip.replay');
  });

  it('a key press stops it too', () => {
    vi.useFakeTimers();
    renderLens({ report: calmReport });
    fireEvent.click(screen.getByText('strip.replay'));
    fireEvent.keyDown(document.body, { key: 'a' });
    act(() => vi.advanceTimersByTime(REPLAY_WEEK_MS * 3));
    expect(selectedWeek()).toBe(0);
  });

  it('ends on the week that changed most, selected', () => {
    vi.useFakeTimers();
    renderLens({ report: calmReport });
    fireEvent.click(screen.getByText('strip.replay'));
    // Each held week schedules the next once React has drawn it, so the clock moves a week at a time.
    for (let week = 0; week < calmReport.weeks.length; week += 1) act(() => vi.advanceTimersByTime(REPLAY_WEEK_MS));
    // 181 → 97 is the largest fall of the fixture's twelve weeks.
    expect(selectedWeek()).toBe(calmReport.weeks.findIndex((week) => week.total === 97));
    shown('strip.replay');
  });

  it('under reduced motion it does not play: it shows the oldest week and arrow keys step', () => {
    vi.useFakeTimers();
    motion.reduce = true;
    renderLens({ report: calmReport });
    fireEvent.click(screen.getByText('strip.replay'));
    act(() => vi.advanceTimersByTime(REPLAY_WEEK_MS * 3));
    expect(selectedWeek()).toBe(0);
    fireEvent.keyDown(screen.getAllByTestId('workarounds-week')[0]!, { key: 'ArrowRight' });
    expect(selectedWeek()).toBe(1);
    expect(document.activeElement).toBe(screen.getAllByTestId('workarounds-week')[1]);
    fireEvent.keyDown(screen.getAllByTestId('workarounds-week')[1]!, { key: 'ArrowLeft' });
    expect(selectedWeek()).toBe(0);
  });

  it('a shown week shows that week’s ranks, and Escape or the button returns to this week', () => {
    renderLens({ report: calmReport });
    expect(screen.getAllByTestId('workarounds-row')).toHaveLength(2);
    const week = calmReport.weeks[0]!;
    fireEvent.click(screen.getAllByTestId('workarounds-week')[0]!);
    const expected = (Object.entries(week.byPlace) as [never, number][]).sort(byRank).slice(0, 5).map(([id]) => id);
    expect(screen.getAllByTestId('workarounds-row').map((row) => row.dataset.place)).toEqual(expected);
    fireEvent.keyDown(screen.getAllByTestId('workarounds-week')[0]!, { key: 'Escape' });
    expect(selectedWeek()).toBe(-1);
    fireEvent.click(screen.getAllByTestId('workarounds-week')[3]!);
    fireEvent.click(screen.getByText('strip.backToNow'));
    expect(selectedWeek()).toBe(-1);
  });

  it('weekly ranks break ties as Rust does: count down, then place id', () => {
    // The case of `workaround-count` `rank.rs` `places_rank_by_count_then_id_...`.
    const counts: [`concept:${string}` | `folder:${string}`, number][] = [
      ['concept:b', 3],
      ['folder:src/views/change-briefing', 37],
      ['concept:a', 3],
      ['concept:c', 12],
      ['folder:x', 1],
      ['folder:y', 2],
      ['folder:z', 2],
    ];
    expect([...counts].sort(byRank).map(([id]) => id)).toEqual([
      'folder:src/views/change-briefing',
      'concept:c',
      'concept:a',
      'concept:b',
      'folder:y',
      'folder:z',
      'folder:x',
    ]);
  });
});

const listedPlaces = () => screen.getAllByTestId('workarounds-row').map((row) => row.dataset.place);
const RANKED_PLACES = manyReport.places.filter((place) => place.rank !== null).map((place) => place.id);
const AFTER_THEM = manyReport.places.find((place) => place.rank === null)!.id;

describe('the places after the five', () => {
  it('says how many there are, and a press lists them without a number', () => {
    const props = renderLens();
    expect(listedPlaces()).toEqual(RANKED_PLACES);
    expect(translated.values.get('morePlaces')).toEqual({ places: 1, count: manyReport.places.find((place) => place.id === AFTER_THEM)!.count });
    fireEvent.click(screen.getByTestId('workarounds-more'));
    expect(listedPlaces()).toEqual([...RANKED_PLACES, AFTER_THEM]);
    const row = screen.getAllByTestId('workarounds-row').at(-1)!;
    expect(row.hasAttribute('data-rank')).toBe(false);
    fireEvent.click(row);
    expect(props.onSelect).toHaveBeenCalledWith(AFTER_THEM);
  });

  it('says nothing of more where every place has a number', () => {
    renderLens({ report: calmReport });
    expect(screen.queryByTestId('workarounds-more')).toBeNull();
  });

  it('are listed when one of them is the place the person comes back to', () => {
    renderLens({ selectedPlaceId: AFTER_THEM });
    expect(listedPlaces()).toContain(AFTER_THEM);
  });
});

describe('the mark of a place whose fix is under way or done', () => {
  const markOn = (placeId: string) => screen.getAllByTestId('workarounds-row').find((row) => row.dataset.place === placeId)?.querySelector<HTMLElement>('[data-testid="workarounds-row-fix"]')?.dataset.mark;
  const verdict = (kind: 'noCheck' | 'worktreeGone'): FixVerdict => ({ kind });

  it.each([
    ['working', null, { phase: 'working' }, 'workarounds-run-working'],
    ['checking', {}, { phase: 'checking' }, 'workarounds-run-checking'],
    ['stopped', {}, { phase: 'stopped' }, 'workarounds-run-stopped'],
    ['notStarted', null, { phase: 'startFailed' }, 'workarounds-run-start-failed'],
    ['waitingMerge', {}, { phase: 'result', verdict: fixedVerdict }, 'workarounds-result-fixed'],
    ['notCounted', {}, { phase: 'result', verdict: verdict('noCheck') }, 'workarounds-result-not-counted'],
    ['waitingMerge', { verdict: fixedVerdict }, undefined, 'workarounds-result-fixed'],
    ['notCountedYet', {}, undefined, 'workarounds-result-not-run'],
    ['working', { state: 'starting' }, undefined, 'workarounds-fix-already-running'],
    ['merged', { state: 'merged', verdict: fixedVerdict }, undefined, 'workarounds-result-merged'],
    ['worktreeGone', { state: 'worktreeGone' }, undefined, 'workarounds-result-worktree-gone'],
    ['worktreeGone', { verdict: verdict('worktreeGone') }, undefined, 'workarounds-result-worktree-gone'],
    ['notStarted', { state: 'startStopped' }, undefined, 'workarounds-start-stopped'],
  ] as const)('%s, as the inspector says it (%o, %o)', (mark, fix, run, inspector) => {
    withFix(fix as Partial<FixRecord> | null, run as Partial<FixRunView> | undefined);
    expect(screen.getByTestId(inspector)).toBeTruthy();
    expect(markOn(LIBRARY_PLACE)).toBe(mark);
    shown(`rowFix.${mark}`);
    expect(screen.getAllByTestId('workarounds-row-fix')).toHaveLength(1);
  });

  it('brings a place after the five into the list, and leaves a past week as it was counted', () => {
    renderLens({ runs: [fixRun({ placeId: AFTER_THEM })] });
    expect(listedPlaces()).toEqual([...RANKED_PLACES, AFTER_THEM]);
    expect(markOn(AFTER_THEM)).toBe('working');
    expect(screen.queryByTestId('workarounds-more')).toBeNull();
    fireEvent.click(screen.getAllByTestId('workarounds-week')[0]!);
    expect(screen.queryByTestId('workarounds-row-fix')).toBeNull();
  });
});

describe('equal counts and short histories', () => {
  it('numbers no place and names no most when every count is equal', () => {
    const places = manyReport.places.map((place) => ({ ...place, count: 2 }));
    renderLens({ report: { ...manyReport, places } });
    shown('listTitleEqual');
    for (const row of screen.getAllByTestId('workarounds-row')) expect(row.hasAttribute('data-rank')).toBe(false);
  });

  it('numbers none of five equal counts when a place after them holds fewer', () => {
    const places = manyReport.places.map((place) => ({ ...place, count: place.rank === null ? 1 : 2 }));
    renderLens({ report: { ...manyReport, places } });
    shown('listTitleEqual');
  });

  it('stands a short history under its last label', () => {
    renderLens({ report: shortReport });
    const cells = [...screen.getByRole('group', { name: 'strip.label' }).children];
    expect(cells).toHaveLength(12);
    expect(cells.at(-1)?.getAttribute('data-now')).toBe('true');
    expect(cells[0]?.getAttribute('data-testid')).toBe('workarounds-week-spare');
  });
});
