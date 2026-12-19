import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FixRecord, FixVerdict } from '@/shared/lib/workarounds';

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
  noneReport,
  shortReport,
} from '../model/lens.fixture';
import { REPLAY_WEEK_MS } from '../model/use-week-replay';
import { WorkaroundsLens, type WorkaroundsLensProps } from './WorkaroundsLens';

// Every string is its catalogue key, so a test reads which States row rendered.
vi.mock('use-intl', () => ({
  useTranslations: () => (key: string) => key,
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
    onSendBack: vi.fn(),
    onDiscard: vi.fn(),
    onRemove: vi.fn(),
    onPutOnMap: vi.fn(),
    onBack: vi.fn(),
    onSetUpAgent: vi.fn(),
    onOpenAgents: vi.fn(),
    onStop: vi.fn(),
    onSeeChange: vi.fn(),
    onCheckAgain: vi.fn(),
    agentReady: true,
    agent: { name: 'Claude Code', provider: 'Anthropic' },
    conceptName: (id) => id,
    fixBranch: (placeId, shape) => `atlas/fix-${shape}-${placeId}`,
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
  motion.reduce = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('WorkaroundsLens states', () => {
  it.each([
    ['not in a Git repository', noRepositoryReport, 'empty.noRepository'],
    ['no TypeScript or JavaScript', noLanguageReport, 'empty.noLanguage'],
  ])('%s: says why and offers the way back, with no strip', (_, report, key) => {
    const props = renderLens({ report });
    shown(key);
    fireEvent.click(screen.getByText('back'));
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('workarounds-strip')).toBeNull();
  });

  it('counting: names the week while the weeks still arrive, and offers no replay yet', () => {
    renderLens({ report: countingReport, progress: { kind: 'week', index: 5, week: countingReport.weeks[4]! } });
    shown('chipCounting');
    expect(screen.getAllByTestId('workarounds-week')).toHaveLength(5);
    expect(screen.queryByText('strip.replay')).toBeNull();
  });

  it('counting before the working tree is counted: the counting line alone', () => {
    renderLens({ report: null, progress: null });
    shown('chipCounting');
    expect(screen.queryByTestId('workarounds-row')).toBeNull();
  });

  it('no workarounds: says so, and the strip with its replay stays', () => {
    renderLens({ report: noneReport });
    shown('empty.none');
    shown('strip.replay');
    expect(screen.getByTestId('workarounds-strip').dataset.variant).toBe('main');
  });

  it('few after a fall: only the counted places rank, and the strip is the content', () => {
    renderLens({ report: calmReport });
    expect(screen.getAllByTestId('workarounds-row').map((row) => row.dataset.rank)).toEqual(['1', '2']);
    expect(screen.getByTestId('workarounds-strip').dataset.variant).toBe('main');
    shown('chip');
    shown('chipChange');
  });

  it('some or many: five ranked rows, off-map ones among them, the share and the strip along the bottom', () => {
    renderLens();
    shown('listTitle');
    expect(screen.getAllByTestId('workarounds-row').map((row) => row.dataset.place)).toEqual(
      manyReport.places.filter((place) => place.rank !== null).map((place) => place.id),
    );
    expect(screen.getAllByText('offMapRow')).toHaveLength(2);
    expect(screen.getAllByText('rowGrowth').length).toBeGreaterThan(0);
    shown('offMapShare');
    expect(screen.getByTestId('workarounds-strip').dataset.variant).toBe('bar');
  });

  it('some files unreadable and a short history: both are said', () => {
    renderLens({ report: shortReport });
    shown('empty.unreadable');
    expect(screen.getByText(/strip\.shortHistory/)).toBeTruthy();
    expect(screen.getByText(/strip\.countedWith/)).toBeTruthy();
  });

  it('an off-map place: why it matters, and the press that puts it on the map', () => {
    const props = renderLens({ selectedPlaceId: 'folder:src/views/change-briefing' });
    const inspector = within(screen.getByTestId('workarounds-inspector'));
    inspector.getByText('offMapHint');
    inspector.getByText('putOnMapScope');
    fireEvent.click(inspector.getByText('putOnMap'));
    expect(props.onPutOnMap).toHaveBeenCalledWith('src/views/change-briefing');
  });

  it('a mapped place: count, most copied shapes with a real line, files, what counts, and the fix press', () => {
    const props = renderLens({ selectedPlaceId: LIBRARY_PLACE });
    const inspector = within(screen.getByTestId('workarounds-inspector'));
    inspector.getByText('mostCopied');
    inspector.getByText('queueMicrotask(() => setDrawn(true));');
    inspector.getByText('files');
    inspector.getByText('countsWhen');
    inspector.getByText('fixScope');
    fireEvent.click(inspector.getByText('fix'));
    expect(props.onFix).toHaveBeenCalledWith(LIBRARY_PLACE, 'stateLater');
  });

  it('no agent ready: says what fixing needs and opens the agents', () => {
    const props = renderLens({ selectedPlaceId: LIBRARY_PLACE, agentReady: false, agent: null });
    shown('fixNeedsAgent');
    expect(screen.queryByText('fix')).toBeNull();
    fireEvent.click(screen.getByText('setUpAgent'));
    expect(props.onSetUpAgent).toHaveBeenCalledOnce();
  });

  it('a fix already runs for this concept: says so instead of the press', () => {
    withFix({});
    shown('fixAlreadyRunning');
    expect(screen.queryByText('fix')).toBeNull();
  });

  it('agent working: the run, the meanwhile line and Stop', () => {
    const props = withFix({}, { phase: 'working' });
    shown('run.working');
    shown('run.meanwhile');
    fireEvent.click(screen.getByText('run.stop'));
    expect(props.onStop).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
  });

  it('checking: names the check run on the old code, then the new', () => {
    withFix({}, { phase: 'checking', check: 'LibraryGrid.test.tsx' });
    shown('run.checking');
  });

  it('fixed, waiting to merge: before and after, struck lines, the check, the branch, and this week outlined', () => {
    const props = withFix({ verdict: fixedVerdict });
    shown('result.fixed');
    shown('result.beforeAfter');
    const removed = within(screen.getByTestId('workarounds-removed')).getAllByText(/setDrawn|setReady/);
    expect(removed.every((line) => line.className.includes('line-through'))).toBe(true);
    shown('result.checkHeld');
    shown('result.waitingMerge');
    shown('strip.fixed');
    expect(screen.getByTestId('workarounds-week-fixed')).toBeTruthy();
    fireEvent.click(screen.getByText('result.seeChange'));
    expect(props.onSeeChange).toHaveBeenCalledOnce();
  });

  it.each<[string, FixVerdict]>([
    ['result.noCheck', { kind: 'noCheck' }],
    ['result.checkPassesOld', { kind: 'checkPassesOld', check: 'LibraryGrid.test.tsx' }],
    ['result.newWorkaround', { kind: 'newWorkaround', count: 2, first: { shape: 'focusLater', file: 'a.ts', line: 1, text: 'x' } }],
  ])('not counted (%s): nothing counts, and the sentence goes back to the same agent', (key, verdict) => {
    const props = withFix({ verdict });
    shown(key);
    expect(screen.queryByText('strip.fixed')).toBeNull();
    shown('result.discard');
    fireEvent.click(screen.getByText('result.sendBack'));
    expect(props.onSendBack).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace', key);
  });

  it.each(['restarted', 'noReport', 'failedToRun'] as const)('check not run (%s): the reason and Check again', (reason) => {
    const props = withFix({ verdict: { kind: 'notRun', reason } });
    shown('result.notRun');
    shown('result.discard');
    fireEvent.click(screen.getByText('result.checkAgain'));
    expect(props.onCheckAgain).toHaveBeenCalledOnce();
  });

  it('stopped: the branch keeps what changed, and the fix can be discarded', () => {
    withFix({}, { phase: 'stopped' });
    shown('result.stopped');
    shown('result.discard');
  });

  it('failed to start: the reason and Open Agents, with no record left', () => {
    const props = withFix(null, { phase: 'startFailed', reason: 'offline' });
    shown('result.startFailed');
    fireEvent.click(screen.getByText('result.openAgents'));
    expect(props.onOpenAgents).toHaveBeenCalledOnce();
  });

  it('merged: fewer this week, and removing the worktree asks first', () => {
    const props = withFix({ state: 'merged', verdict: fixedVerdict });
    expect(screen.getAllByText('result.merged').length).toBe(2);
    fireEvent.click(screen.getByText('result.removeWorktree'));
    shown('result.removeConfirm');
    fireEvent.click(screen.getByTestId('workarounds-confirm-yes'));
    expect(props.onRemove).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
  });

  it('worktree moved or deleted: says so and offers nothing that deletes', () => {
    withFix({ state: 'worktreeGone' });
    shown('result.worktreeGone');
    expect(screen.queryByText('result.discard')).toBeNull();
  });

  it('discard asks with the worktree and branch, and only the confirmation discards', () => {
    const props = withFix({ verdict: fixedVerdict });
    fireEvent.click(screen.getByTestId('workarounds-discard'));
    shown('result.discardConfirm');
    expect(props.onDiscard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('result.discardYes'));
    expect(props.onDiscard).toHaveBeenCalledWith('atlas/fix-stateLater-library-workspace');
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

  it('a shown week steps the list to that week’s counts', () => {
    renderLens({ report: calmReport });
    expect(screen.getAllByTestId('workarounds-row')).toHaveLength(2);
    fireEvent.click(screen.getAllByTestId('workarounds-week')[0]!);
    expect(screen.getAllByTestId('workarounds-row')).toHaveLength(5);
  });
});
