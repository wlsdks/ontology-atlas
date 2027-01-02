import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { computerPanel } from '@/shared/lib/work-status/bar-panels';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';

import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import type { Monitor } from '../../model/monitor-view';
import { LOAD_PENDING, type WorktreeLoadState } from '../../model/use-worktree-load';
import { ComputerPanel } from './ComputerPanel';

const GB = 1024 ** 3;
const SAMPLE: LoadRead = {
  status: 'read', sessions: { 301: { cpuCores: 0, memoryBytes: 0, commands: [], groups: [], stepCpuCores: null } }, outsidePrograms: null, weights: [],
  mac: { memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 9, coreCount: 18, gpuPercent: null, loadAverage1: null },
  ports: [{ ports: [8080], holder: { kind: 'outside' }, isServer: false, isAirplay: false, tool: 'other', name: 'Sample Server', app: null, script: null, folder: ['sample-folder'], worktreeId: null, startedAt: null, memoryBytes: null, stopPid: null }],
};
const tab = (load: Partial<WorktreeLoadState>, more: Partial<Monitor> = {}) => (
  <IntlProvider locale="en" messages={en}>
    <ComputerPanel monitor={monitorOf({ load: { ...LOAD_PENDING, ...load }, ...more })} />
  </IntlProvider>
);
const openPorts = () => fireEvent.click(screen.getByRole('radio', { name: /^Ports/ }));
beforeEach(() => computerPanel.open());
afterEach(cleanup);

it('keeps the last good ports through a failed read, and drops them with every other name once the page was hidden', () => {
  const { rerender } = render(tab({ status: 'read', sample: SAMPLE }));
  openPorts();
  rerender(tab({ status: 'failed', sample: null }));
  expect(screen.getByText('Sample Server')).toBeTruthy();
  expect(screen.getByTitle('sample-folder')).toBeTruthy();
  rerender(tab({ status: 'failed', sample: null, namesGone: true }));
  rerender(tab({ status: 'failed', sample: null, namesGone: false }));
  expect(screen.queryByText('Sample Server')).toBeNull();
  expect(screen.queryByTitle('sample-folder')).toBeNull();
});

it('says figures no later sample came for were not read again, and offers no stop on their ports', () => {
  const session = sessionOf(1);
  const ports = SAMPLE.ports!.map(port => ({ ...port, holder: { kind: 'session' as const, pid: session.agent.pid! }, isServer: true, isAirplay: false, stopPid: 11, startedAt: 1_766_397_540 }));
  const sample: LoadRead = { ...SAMPLE, ports };
  const at = (nowMs: number) => tab({ status: 'read', sample }, { nowMs, visible: true, sessions: [session] });
  const { rerender } = render(at(1_000_000));
  openPorts();
  expect(screen.queryByText(en.workStatus.tower.failed)).toBeNull();
  expect(screen.getByTestId('monitor-stop-server')).toBeEnabled();
  rerender(at(1_000_000 + 60_000));
  expect(screen.getByText(en.workStatus.tower.failed)).toBeTruthy();
  expect(screen.getByTestId('monitor-stop-server')).toBeDisabled();
});

it('names each agent of another folder, offers nothing on it, and drops it with every other name', () => {
  const load = { memoryBytes: 6 * GB, cpuCores: 4, commands: [], groups: [{ tool: 'agent' as const, count: 1, memoryBytes: GB, cpuCores: 0 }, { tool: 'rust' as const, count: 3, memoryBytes: 5 * GB, cpuCores: 4 }] };
  const agents = [{ tool: 'codex' as const, folder: ['shop', 'web'], load }, { tool: 'claudeCode' as const, folder: [], load }];
  const sample: LoadRead = { ...SAMPLE, outsidePrograms: { programs: [], rest: null, agents } };
  const { rerender } = render(tab({ status: 'read', sample }));
  const rows = screen.getAllByTestId('monitor-programs-elsewhere');
  expect(rows[0]).toHaveTextContent(/^shop\/webCodex/);
  expect(rows[1]).toHaveTextContent(new RegExp(`^${en.workStatus.resources.unnamedFolder}Claude Code`));
  expect(rows[0]!.querySelector('button')).toBeNull();
  rerender(tab({ status: 'failed', sample: null, namesGone: true }));
  expect(screen.queryByTestId('monitor-programs-elsewhere')).toBeNull();
});

it('says over each bar what is used of the whole, and that it is being read until a figure is known', () => {
  const pressed: LoadRead = { ...SAMPLE, mac: { ...SAMPLE.mac!, memoryUsedBytes: 61 * GB, cpuCores: null } };
  const judgement = { ...LOAD_PENDING.judgement, verdict: 'over' as const, cause: 'pressureCritical' as const };
  const { rerender } = render(tab({ status: 'read', sample: pressed, judgement }));
  const heading = (id: string) => screen.getByTestId(`monitor-bar-${id}`);
  expect(heading('memory')).toHaveTextContent(/^Memory61.0 \/ 64 GB3.0 free$/);
  expect(heading('cpu')).toHaveTextContent(/^CPUReading$/);
  rerender(tab({ status: 'read', sample: SAMPLE }));
  expect(heading('memory')).toHaveTextContent(/^Memory31.0 \/ 64 GB33.0 free$/);
  expect(heading('cpu')).toHaveTextContent(/^CPU9.0 \/ 18 Cores9.0 free$/);
});

it('has rows that together say what the bars say, macOS last', () => {
  const programs = Array.from({ length: 8 }, (_, index) => ({ name: `p${index}`, app: null, plain: null, count: 1, cpuCores: 0.5, memoryBytes: GB }));
  const sessions = { 301: { cpuCores: 2, memoryBytes: 3 * GB, commands: [], groups: [] }, 302: { cpuCores: 0, memoryBytes: 0, commands: [], groups: [] }, 303: { cpuCores: 0, memoryBytes: 0, commands: [], groups: [] } };
  render(tab({ status: 'read', sample: { ...SAMPLE, sessions, outsidePrograms: { programs, rest: null, agents: [] } } }, { sessions: [1, 2, 3].map(number => sessionOf(number)) }));
  const rows = [...screen.getByTestId('monitor-programs').querySelectorAll('li')];
  const figures = rows.map(row => [...row.querySelectorAll('.tabular-nums.text-right')].map(figure => Number.parseFloat(figure.textContent!)));
  expect(figures.every(({ length }) => length === 2)).toBe(true);
  expect(figures.reduce((sum, [cores]) => sum + cores!, 0)).toBeCloseTo(9);
  expect(figures.reduce((sum, [, gb]) => sum + gb!, 0)).toBeCloseTo(31);
  expect(screen.getByTestId('monitor-programs-small')).toHaveTextContent('Sample session 2');
  expect(rows.at(-1)).toHaveTextContent(/^macOS/);
});
