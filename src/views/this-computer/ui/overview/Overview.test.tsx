import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { LOAD_PENDING } from '@/widgets/work-monitor/model/use-worktree-load';

import en from '../../../../../messages/en.json';
import { Overview, type Side } from './Overview';

vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
afterEach(cleanup);

const GB = 1024 ** 3;
const names = Array.from({ length: 8 }, (_, index) => `program-${index}`);
const SAMPLE: LoadRead = {
  status: 'read', ports: null,
  mac: { cpuCores: 9, coreCount: 18, memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
  sessions: { 301: { cpuCores: 3, memoryBytes: GB, groups: [{ tool: 'rust', count: 2, cpuCores: 3, memoryBytes: GB }] } },
  outsidePrograms: { programs: names.map((name, index) => ({ name, app: null, plain: null, count: 1, cpuCores: 0, memoryBytes: (8 - index) * GB / 10 })), rest: null, agents: [] },
  weights: [{ who: { kind: 'session', pid: 301 }, share: 0.17 }],
};

function Page({ openTab, sample = SAMPLE }: { openTab: () => void; sample?: LoadRead }) {
  const [side, setSide] = useState<Side>('columns');
  const monitor = monitorOf({ sessions: [sessionOf(1)], load: { ...LOAD_PENDING, status: 'read', sample } });
  return <IntlProvider locale="en" messages={en}><Overview monitor={{ ...monitor, go: { ...monitor.go, openTab } }} side={side} onSide={setSide} onPorts={() => undefined} onDisk={() => undefined} /></IntlProvider>;
}

it('opens the programs in the place of the columns, and Escape brings the columns and the focus back', () => {
  render(<Page openTab={() => undefined} />);
  const press = screen.getByTestId('computer-more-programs');
  const shown = names.filter((name) => screen.queryByTitle(new RegExp(`^${name}:`))).length;
  expect(press).toHaveTextContent(`${8 - shown} more`);
  fireEvent.click(press);
  expect(screen.getAllByTestId('computer-program').map((row) => row.textContent)).toHaveLength(8);
  expect(screen.getAllByTestId('computer-program')[0]).toHaveTextContent('program-0800 MB0.0');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByTestId('computer-program-list')).toBeNull();
  expect(screen.getByTestId('computer-more-programs')).toHaveFocus();
});

it('leads from the one that uses most to its session', () => {
  const openTab = vi.fn();
  render(<Page openTab={openTab} />);
  fireEvent.click(screen.getByRole('button', { name: en.thisComputer.openSession }));
  expect(openTab).toHaveBeenCalledWith('sessions', { session: 'k1' });
});

it('gives the keyboard the button that ends the list, and the heading once that button is gone', () => {
  const [first] = SAMPLE.outsidePrograms!.programs;
  render(<Page openTab={() => undefined} sample={{ ...SAMPLE, outsidePrograms: { programs: [first!], rest: null, agents: [] } }} />);
  fireEvent.click(screen.getByRole('button', { name: /^program-0:/ }));
  expect(screen.getByTestId('computer-more-programs')).toHaveFocus();
  fireEvent.click(screen.getByTestId('computer-more-programs'));
  expect(screen.getByRole('heading', { name: en.workStatus.resources.programs })).toHaveFocus();
});

it('counts programs and not processes past the named ones, and says no figure for cores that were not read', () => {
  const programs = SAMPLE.outsidePrograms!.programs.map((program) => ({ ...program, cpuCores: null }));
  render(<Page openTab={() => undefined} sample={{ ...SAMPLE, outsidePrograms: { programs, rest: { programs: 3, count: 90, cpuCores: null, memoryBytes: GB }, agents: [] } }} />);
  expect(screen.getByRole('button', { name: /^program-0:/ })).toHaveAccessibleName('program-0: 0.8 GB');
  fireEvent.click(screen.getByTestId('computer-more-programs'));
  expect(screen.getByTestId('computer-more-programs')).toHaveTextContent('11 programs');
  const rows = screen.getAllByTestId('computer-program').map((row) => row.textContent);
  expect(rows.at(-1)).toContain('3 more');
  expect(rows.join()).not.toContain('0.0');
});

it('names nobody as using the most while the cores are not read', () => {
  const { rerender } = render(<Page openTab={() => undefined} />);
  expect(screen.getByTestId('computer-heaviest')).toBeVisible();
  const sessions: LoadRead['sessions'] = { 301: { cpuCores: null, memoryBytes: GB, groups: [{ tool: 'rust', count: 2, cpuCores: null, memoryBytes: GB }] } };
  rerender(<Page openTab={() => undefined} sample={{ ...SAMPLE, sessions }} />);
  expect(screen.queryByTestId('computer-heaviest')).toBeNull();
});
