import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';

import { monitorOf } from '../../model/monitor.fixture';
import { LOAD_PENDING, type WorktreeLoadState } from '../../model/use-worktree-load';
import { ResourcesTab } from './ResourcesTab';

const GB = 1024 ** 3;
const SAMPLE: LoadRead = {
  status: 'read', worktrees: {}, outside: [], sessions: {}, outsidePrograms: null,
  mac: { memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 9, coreCount: 18, gpuPercent: null },
  ports: [{ port: 8080, holder: { kind: 'outside' }, tool: 'node', name: 'Sample Server', memoryBytes: null, stop: null }],
};
const tab = (load: Partial<WorktreeLoadState>) => (
  <IntlProvider locale="en" messages={en}>
    <ResourcesTab monitor={monitorOf({ load: { ...LOAD_PENDING, ...load } })} />
  </IntlProvider>
);
afterEach(cleanup);

it('keeps the last good ports through a failed read, and drops them with every other name once the page was hidden', () => {
  const { rerender } = render(tab({ status: 'read', sample: SAMPLE }));
  rerender(tab({ status: 'failed', sample: null }));
  expect(screen.getByText('Sample Server')).toBeTruthy();
  rerender(tab({ status: 'failed', sample: null, namesGone: true }));
  rerender(tab({ status: 'failed', sample: null, namesGone: false }));
  expect(screen.queryByText('Sample Server')).toBeNull();
});
