import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { tellThisComputer } from '@/shared/lib/work-status/this-computer';
import type { Monitor, MonitorSession } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { LOAD_PENDING, type WorktreeLoadState } from '@/widgets/work-monitor/model/use-worktree-load';
import { SESSIONS_AWAITED_MS } from '@/widgets/work-monitor/ui/bar/use-shown-reading';
import { idleDisk } from '@/widgets/work-monitor/ui/resources/disk-run';

import en from '../../../../../messages/en.json';
import { Overview, OverviewToCome } from './Overview';

vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
beforeEach(() => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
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
  const [showsAll, setShowsAll] = useState(false);
  const [session, select] = useState<string | null>(null);
  const monitor = monitorOf({ sessions: [sessionOf(1)], load: { ...LOAD_PENDING, status: sample ? 'read' : 'pending', sample, ...load }, ...more });
  const selected = monitor.sessions.find(({ key }) => key === session) ?? null;
  return (
    <IntlProvider locale="en" messages={en}>
      <Overview monitor={{ ...monitor, selected, go: { ...monitor.go, openTab, select } }} disk={idleDisk(monitor.root)} chart={{ unit: 'cpu', span: 15, at: null, choose: () => undefined }}
        showsAll={showsAll} onShowAll={setShowsAll} onPort={() => undefined} onCleanUp={() => undefined} onWork={() => undefined} />
    </IntlProvider>
  );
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
  expect(screen.getByTestId('computer-programs-rest')).toHaveTextContent('4 other programs');
  press.focus();
  fireEvent.click(press);
  expect(press).toHaveFocus();
  expect(press).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(press).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getAllByTestId('computer-program')).toHaveLength(5);
});

it('opens a session beside the list, leads to it in Work, and gives the row its focus back on Escape', () => {
  const openTab = vi.fn();
  render(<Page openTab={openTab} />);
  const row = screen.getByRole('button', { name: 'No. 1 Sample session 1' });
  fireEvent.click(row);
  expect(row).toHaveAttribute('aria-current', 'true');
  expect(screen.getAllByTestId('computer-kind')).toHaveLength(2);
  fireEvent.click(screen.getByTestId('computer-open-session'));
  expect(openTab).toHaveBeenCalledWith('sessions', { session: 'k1' });
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(row).toHaveFocus();
  expect(row).not.toHaveAttribute('aria-current');
});

it('with nobody at work names the sessions that ended lately, the last first, and leads to them', () => {
  const openTab = vi.fn();
  const over = [1, 2].map((number) => sessionOf(number, {}, { endedAtMs: FIXTURE_NOW_MS - (3 - number) * 60_000 }));
  const { unmount } = render(<Page sessions={over} openTab={openTab} root="/over" />);
  const rows = within(screen.getByTestId('computer-ended')).getAllByRole('button');
  expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['Open session: Sample session 2', 'Open session: Sample session 1']);
  fireEvent.click(rows[0]!);
  expect(openTab).toHaveBeenCalledWith('sessions', { session: 'k2' });
  unmount();
  render(<Page sessions={[...over, sessionOf(3)]} root="/one-works" />);
  expect(screen.queryByTestId('computer-ended')).toBeNull();
});

it('leads from the count of those that wait to the one that waited longest, and then to the next', () => {
  const waits = (number: number, agoS: number) => sessionOf(number, { group: 'needsYou', ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', question: `Question ${number}`, sinceMs: FIXTURE_NOW_MS - agoS * 1000 } as MonitorSession['agent']['ask'] });
  const used = SAMPLE.sessions[301]!;
  render(<Page sessions={[waits(1, 10), sessionOf(2), waits(3, 90)]} sample={{ ...SAMPLE, sessions: { 301: used, 302: used, 303: used } }} root="/waits" />);
  const count = screen.getByRole('button', { name: '2 wait for you' });
  fireEvent.click(count);
  expect(screen.getByTestId('computer-question')).toHaveTextContent('Question 3');
  fireEvent.click(count);
  expect(screen.getByTestId('computer-question')).toHaveTextContent('Question 1');
});

it('draws what a session runs by the cores alone while those are chosen, and nothing for what reads 0.0', () => {
  const group = (tool: 'rust' | 'node' | 'git', cpuCores: number, gb: number) => ({ tool, count: 1, cpuCores, memoryBytes: gb * GB });
  render(<Page sample={{ ...SAMPLE, sessions: { 301: { cpuCores: 3.04, memoryBytes: 4 * GB, groups: [group('rust', 2, 0.5), group('node', 1, 0.5), group('git', 0.04, 3)] } } }} root="/kinds" />);
  fireEvent.click(screen.getByRole('button', { name: 'No. 1 Sample session 1' }));
  expect(screen.getAllByTestId('computer-kind')).toHaveLength(3);
  expect(screen.getAllByTestId('computer-kind-bar').map(({ style }) => style.width)).toEqual(['100%', '50%']);
});

it('has macOS and the programs by their memory, and the others last', () => {
  render(<Page />);
  const rows = within(screen.getByTestId('computer-programs')).getAllByRole('listitem');
  const gb = rows.map((row) => figuresOf(row)[1]!);
  expect(gb.slice(0, -1)).toEqual(gb.slice(0, -1).toSorted((a, b) => b - a));
  expect(rows.at(-1)).toHaveAttribute('data-testid', 'computer-programs-rest');
});

it('glides the agents of other folders to their new places, and moves none while the pointer is on the list', () => {
  const elsewhere = (heaviest: string): LoadRead => ({
    ...SAMPLE,
    outsidePrograms: { ...SAMPLE.outsidePrograms!, agents: ['first', 'second'].map((folder) => ({ tool: 'claudeCode' as const, folder: [folder], load: { cpuCores: folder === heaviest ? 2 : 1, memoryBytes: GB, groups: [] } })) },
  });
  const names = () => screen.getAllByTestId('computer-agent').map((row) => row.dataset.glide);
  const glided: (string | undefined)[] = [];
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function offsetTop(this: HTMLElement) { return [...this.parentElement!.children].indexOf(this) * 32; });
  Object.assign(HTMLElement.prototype, { getAnimations: () => [], animate(this: HTMLElement) { glided.push(this.dataset.glide); return {}; } });
  const [first, second] = ['agent:claudeCode:first', 'agent:claudeCode:second'];

  const { rerender } = render(<Page sample={elsewhere('first')} root="/agents" />);
  expect(names()).toEqual([first, second]);
  rerender(<Page sample={elsewhere('second')} root="/agents" />);
  expect(names()).toEqual([second, first]);
  expect(glided).toEqual([second, first]);

  fireEvent.pointerEnter(screen.getByTestId('computer-overview'));
  rerender(<Page sample={elsewhere('first')} root="/agents" />);
  expect(names()).toEqual([second, first]);
  fireEvent.pointerLeave(screen.getByTestId('computer-overview'));
  expect(names()).toEqual([first, second]);
});

it('with the reading off names the sessions that ended under those at work', () => {
  render(<Page sessions={[sessionOf(1), sessionOf(2, {}, { endedAtMs: FIXTURE_NOW_MS - 60_000 })]} sample={null} load={{ ...LOAD_PENDING, status: 'off' }} root="/off" />);
  expect(within(screen.getByTestId('computer-list')).getByTestId('computer-ended')).toHaveTextContent('Sample session 2');
  expect(screen.getAllByTestId('computer-ended')).toHaveLength(1);
});

it('says that the CPU is being measured, and never 0, while there is no rate', () => {
  render(<Page sample={CORELESS} />);
  expect(screen.getByTestId('computer-bar-cores')).toHaveTextContent(en.workStatus.resources.measuringCpu);
  expect(within(screen.getByTestId('computer-session')).getAllByTestId('computer-figure').map((figure) => figure.textContent)).toEqual(['-', '1.0']);
});

it('shows the totals the foot of the window says until its own reading is there', () => {
  vi.useFakeTimers();
  try {
    tellThisComputer(SAMPLE);
    const { unmount } = render(<IntlProvider locale="en" messages={en}><OverviewToCome minutes={15} /></IntlProvider>);
    const hasTotals = () => {
      expect(screen.getByTestId('computer-bar-cores')).toHaveTextContent('9.0');
      expect(screen.getByTestId('computer-bar-gb')).toHaveTextContent('31.0');
      expect(screen.queryByTestId('computer-reading')).toBeNull();
      act(() => vi.advanceTimersByTime(200));
      expect(screen.getByTestId('computer-reading')).toBeVisible();
    };
    hasTotals();
    unmount();
    render(<Page root="/told" sample={null} reading />);
    hasTotals();
  } finally {
    vi.useRealTimers();
  }
});

it('waits a moment for the sessions, so that both land together, and then shows the programs without them', () => {
  vi.useFakeTimers();
  try {
    render(<Page reading sessions={[]} root="/late" />);
    expect(screen.queryByTestId('computer-programs')).toBeNull();
    act(() => vi.advanceTimersByTime(SESSIONS_AWAITED_MS));
    expect(screen.getAllByTestId('computer-program')).toHaveLength(5);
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
    expect(screen.getAllByTestId('computer-program')).toHaveLength(5);
    unmount();
    vi.advanceTimersByTime(10_000);
    render(<Page sample={null} reading />);
    expect(screen.queryByTestId('computer-programs')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('says of a session that only its process tells of that it runs, and never that it works', () => {
  render(<Page sessions={[sessionOf(1, { isListed: false }), sessionOf(2)]} sample={{ ...SAMPLE, sessions: { 301: SAMPLE.sessions[301]!, 302: SAMPLE.sessions[301]! } }} root="/only-runs" />);
  expect(screen.getAllByTestId('computer-state').map(({ textContent }) => textContent)).toEqual([en.workStatus.startWork.runs, en.workStatus.group.working]);
});
