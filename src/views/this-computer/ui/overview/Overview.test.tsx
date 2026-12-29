import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { tellThisComputer } from '@/shared/lib/work-status/this-computer';
import type { Monitor } from '@/widgets/work-monitor';
import { monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { LOAD_PENDING, type WorktreeLoadState } from '@/widgets/work-monitor/model/use-worktree-load';
import { SESSIONS_AWAITED_MS } from '@/widgets/work-monitor/ui/bar/use-shown-reading';
import { idleDisk } from '@/widgets/work-monitor/ui/resources/disk-run';

import en from '../../../../../messages/en.json';
import { Overview, OverviewToCome, type Side } from './Overview';

vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
beforeEach(() => void vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const GB = 1024 ** 3;
const names = Array.from({ length: 9 }, (_, index) => `program-${index}`);
const MAC = { cpuCores: 9, coreCount: 18, memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal' as const, gpuPercent: null, loadAverage1: null };
const SAMPLE: LoadRead = {
  status: 'read', ports: null, mac: MAC,
  sessions: { 301: { cpuCores: 3, memoryBytes: GB, groups: [{ tool: 'rust', count: 2, cpuCores: 2.5, memoryBytes: GB / 2 }, { tool: 'agent', count: 1, cpuCores: 0.5, memoryBytes: GB / 2 }] } },
  outsidePrograms: { programs: names.map((name, index) => ({ name, app: null, plain: null, count: 1, cpuCores: 0.1, memoryBytes: ((9 - index) * GB) / 10 })), rest: null, agents: [] },
  weights: [{ who: { kind: 'session', pid: 301 }, share: 0.17 }],
};
const CORELESS: LoadRead = { ...SAMPLE, mac: { ...MAC, cpuCores: null }, sessions: { 301: { cpuCores: null, memoryBytes: GB, groups: [] } } };

function Page({ openTab = () => undefined, load, sample = SAMPLE, ...more }: { openTab?: () => void; load?: Partial<WorktreeLoadState>; sample?: LoadRead | null } & Partial<Monitor>) {
  const [side, setSide] = useState<Side>('glance');
  const monitor = monitorOf({ sessions: [sessionOf(1)], load: { ...LOAD_PENDING, status: sample ? 'read' : 'pending', sample, ...load }, ...more });
  return <IntlProvider locale="en" messages={en}><Overview monitor={{ ...monitor, go: { ...monitor.go, openTab } }} disk={idleDisk(monitor.root)} side={side} onSide={setSide} onCleanUp={() => undefined} /></IntlProvider>;
}

const figuresOf = (row: HTMLElement) => within(row).getAllByTestId('computer-figure').map((figure) => Number.parseFloat(figure.textContent!));

it('has rows whose figures add up to the figures over them, folded and unfolded', () => {
  render(<Page />);
  const check = () => {
    const rows = ['computer-session', 'computer-program', 'computer-programs-rest', 'computer-system'].flatMap((id) => screen.queryAllByTestId(id)).filter((row) => within(row).queryAllByTestId('computer-figure').length > 0);
    const sums = [0, 1].map((column) => rows.reduce((sum, row) => sum + figuresOf(row)[column]!, 0));
    expect(sums[0]).toBeCloseTo(9, 1);
    expect(sums[1]).toBeCloseTo(31, 0);
  };
  check();
  fireEvent.click(screen.getByTestId('computer-more-programs'));
  expect(screen.getAllByTestId('computer-program')).toHaveLength(9);
  check();
});

it('unfolds the other programs in their place, keeps the focus on the press, and folds them with Escape', () => {
  render(<Page />);
  const press = screen.getByTestId('computer-more-programs');
  expect(screen.getByTestId('computer-programs-rest')).toHaveTextContent('2 other programs');
  press.focus();
  fireEvent.click(press);
  expect(press).toHaveFocus();
  expect(press).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(press).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getAllByTestId('computer-program')).toHaveLength(7);
});

it('leads from the one that uses most to its session', () => {
  const openTab = vi.fn();
  render(<Page openTab={openTab} />);
  fireEvent.click(screen.getByRole('button', { name: `${en.thisComputer.openSession}: Sample session 1` }));
  expect(openTab).toHaveBeenCalledWith('sessions', { session: 'k1' });
});

it('shows what one or two sessions run, and of more only once it is asked for', () => {
  const { unmount } = render(<Page />);
  const unfold = () => screen.getByRole('button', { name: 'Sample session 1' });
  expect(unfold()).toHaveAttribute('aria-expanded', 'true');
  unmount();
  const { 301: held } = SAMPLE.sessions;
  render(<Page root="/three" sessions={[1, 2, 3].map((number) => sessionOf(number))} sample={{ ...SAMPLE, sessions: { 301: held!, 302: held!, 303: held! } }} />);
  expect(unfold()).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(unfold());
  expect(unfold()).toHaveAttribute('aria-expanded', 'true');
});

it('says that the CPU is being measured, and never 0 or a heaviest one, while there is no rate', () => {
  render(<Page sample={CORELESS} />);
  expect(screen.getByTestId('computer-table')).toHaveTextContent(en.workStatus.resources.measuringCpu);
  expect(screen.queryByTestId('computer-heaviest')).toBeNull();
  expect(screen.queryAllByTestId('computer-row-cores')).toEqual([]);
  expect(figuresOf(screen.getByTestId('computer-session'))).toEqual([1]);
});

it('shows the totals the foot of the window says until its own reading is there', () => {
  tellThisComputer(SAMPLE);
  const { unmount } = render(<IntlProvider locale="en" messages={en}><OverviewToCome /></IntlProvider>);
  const hasTotals = () => {
    expect(screen.getByTestId('computer-bar-cores')).toHaveTextContent('9.0');
    expect(screen.getByTestId('computer-bar-gb')).toHaveTextContent('31.0');
    expect(screen.getByTestId('computer-reading')).toBeVisible();
  };
  hasTotals();
  unmount();
  render(<Page root="/told" sample={null} reading />);
  hasTotals();
});

it('waits a moment for the sessions, so that both land together, and then shows the programs without them', () => {
  vi.useFakeTimers();
  try {
    render(<Page reading sessions={[]} root="/late" />);
    expect(screen.queryByTestId('computer-table')).toBeNull();
    act(() => vi.advanceTimersByTime(SESSIONS_AWAITED_MS));
    expect(screen.getAllByTestId('computer-program')).toHaveLength(9);
  } finally {
    vi.useRealTimers();
  }
});

it('comes back with what it showed, says how old it is, and forgets it after ten seconds', () => {
  vi.useFakeTimers({ now: 1_766_400_000_000 });
  try {
    render(<Page />).unmount();
    const { unmount } = render(<Page sample={null} reading />);
    expect(screen.getByTestId('computer-left-age')).toBeVisible();
    expect(screen.getAllByTestId('computer-program')).toHaveLength(7);
    unmount();
    vi.advanceTimersByTime(10_000);
    render(<Page sample={null} reading />);
    expect(screen.queryByTestId('computer-table')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
