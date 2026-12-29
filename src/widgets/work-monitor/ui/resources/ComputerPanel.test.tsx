import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { computerPanel } from '@/shared/lib/work-status/computer-panel';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';

import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import type { Monitor } from '../../model/monitor-view';
import { LOAD_PENDING, type WorktreeLoadState } from '../../model/use-worktree-load';
import { ComputerPanel } from './ComputerPanel';

const GB = 1024 ** 3;
const SAMPLE: LoadRead = {
  status: 'read', sessions: {}, outsidePrograms: null, weights: [],
  mac: { memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 9, coreCount: 18, gpuPercent: null, loadAverage1: null },
  ports: [{ ports: [8080], holder: { kind: 'outside' }, isServer: false, isAirplay: false, tool: 'other', name: 'Sample Server', app: null, script: null, folder: ['sample-folder'], startedAt: null, memoryBytes: null, stopPid: null }],
};
const tab = (load: Partial<WorktreeLoadState>, more: Partial<Monitor> = {}) => (
  <IntlProvider locale="en" messages={en}>
    <ComputerPanel monitor={monitorOf({ load: { ...LOAD_PENDING, ...load }, ...more })} />
  </IntlProvider>
);
beforeEach(() => computerPanel.open());
afterEach(cleanup);

it('keeps the last good ports through a failed read, and drops them with every other name once the page was hidden', () => {
  const { rerender } = render(tab({ status: 'read', sample: SAMPLE }));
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
  expect(screen.queryByText(en.workStatus.tower.failed)).toBeNull();
  expect(screen.getByTestId('monitor-stop-server')).toBeEnabled();
  rerender(at(1_000_000 + 60_000));
  expect(screen.getByText(en.workStatus.tower.failed)).toBeTruthy();
  expect(screen.getByTestId('monitor-stop-server')).toBeDisabled();
});

it('names each agent of another folder with what it runs, offers nothing on it, and drops it with every other name', () => {
  const load = { memoryBytes: 6 * GB, cpuCores: 4, groups: [{ tool: 'agent' as const, count: 1, memoryBytes: GB, cpuCores: 0 }, { tool: 'rust' as const, count: 3, memoryBytes: 5 * GB, cpuCores: 4 }] };
  const agents = [{ tool: 'codex' as const, folder: ['shop', 'web'], load }, { tool: 'claudeCode' as const, folder: [], load }];
  const sample: LoadRead = { ...SAMPLE, outsidePrograms: { programs: [], rest: null, agents } };
  const { rerender } = render(tab({ status: 'read', sample }));
  const rows = screen.getAllByTestId('monitor-programs-elsewhere');
  expect(rows[0]).toHaveTextContent(/^shop\/web.*Codex, /);
  expect(rows[1]).toHaveTextContent(new RegExp(`^${en.workStatus.resources.unnamedFolder}.*Claude Code, `));
  expect(rows[0]!.querySelector('button')).toBeNull();
  rerender(tab({ status: 'failed', sample: null, namesGone: true }));
  expect(screen.queryByTestId('monitor-programs-elsewhere')).toBeNull();
});

it('says over each bar what is used of the whole, and that it is being read until a figure is known', () => {
  const pressed: LoadRead = { ...SAMPLE, mac: { ...SAMPLE.mac!, memoryUsedBytes: 61 * GB, cpuCores: null } };
  const judgement = { ...LOAD_PENDING.judgement, verdict: 'over' as const, cause: 'pressureCritical' as const };
  const { rerender } = render(tab({ status: 'read', sample: pressed, judgement }));
  const heading = (id: string) => screen.getByTestId(`monitor-bar-${id}`);
  expect(heading('memory')).toHaveTextContent(/^Memory61 \/ 64 GB/);
  expect(heading('cpu')).toHaveTextContent(/^CPUReading$/);
  rerender(tab({ status: 'read', sample: SAMPLE }));
  expect(heading('memory')).toHaveTextContent(/^Memory31 \/ 64 GB33 GB free$/);
  expect(heading('cpu')).toHaveTextContent(/^CPU9.0 \/ 18 Cores9.0 Cores free$/);
});
