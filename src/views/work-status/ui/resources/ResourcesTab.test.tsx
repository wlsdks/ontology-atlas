import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';

import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import type { Monitor } from '../../model/monitor-view';
import { LOAD_PENDING, type WorktreeLoadState } from '../../model/use-worktree-load';
import { ResourcesTab } from './ResourcesTab';

const GB = 1024 ** 3;
const SAMPLE: LoadRead = {
  status: 'read', sessions: {}, outsidePrograms: null,
  mac: { memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 9, coreCount: 18, gpuPercent: null, loadAverage1: null },
  ports: [{ ports: [8080], holder: { kind: 'outside' }, tool: 'other', name: 'Sample Server', script: null, processes: 1, folder: ['sample-folder'], startedAt: null, memoryBytes: null, stopPid: null }],
};
const tab = (load: Partial<WorktreeLoadState>, more: Partial<Monitor> = {}) => (
  <IntlProvider locale="en" messages={en}>
    <ResourcesTab monitor={monitorOf({ load: { ...LOAD_PENDING, ...load }, ...more })} />
  </IntlProvider>
);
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
  const ports = SAMPLE.ports!.map(port => ({ ...port, holder: { kind: 'session' as const, pid: session.agent.pid! }, stopPid: 11, startedAt: 1_766_397_540 }));
  const sample: LoadRead = { ...SAMPLE, ports };
  const at = (nowMs: number) => tab({ status: 'read', sample }, { nowMs, visible: true, sessions: [session] });
  const { rerender } = render(at(1_000_000));
  expect(screen.queryByText(en.workStatus.tower.failed)).toBeNull();
  expect(screen.getByTestId('monitor-stop-server')).toBeEnabled();
  rerender(at(1_000_000 + 60_000));
  expect(screen.getByText(en.workStatus.tower.failed)).toBeTruthy();
  expect(screen.getByTestId('monitor-stop-server')).toBeDisabled();
});
