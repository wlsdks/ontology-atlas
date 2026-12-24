import { act, render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { workRuns } from '@/features/work-run';
import type { Feature } from '@/shared/lib/features/feature';

import { FeatureSeats } from './FeatureSeats';

const listed = vi.hoisted(() => ({ features: [] as Feature<string>[] }));
vi.mock('@/features/listed', () => ({ get FEATURES() { return listed.features; } }));
const report = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/failures/report-webview-error', () => ({ reportWebviewError: report }));

const Quiet = vi.fn(() => null);

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
  report.mockReset();
});

it('mounts what a listed feature keeps on every screen, and starts the count of one that left the list', () => {
  listed.features = [{ id: 'probe', shell: Quiet }, { id: 'quiet' }];
  window.localStorage.setItem('atlas.feature.probe.sound', 'off');
  window.localStorage.setItem('atlas.feature.gone.sound', 'off');
  render(<FeatureSeats />);
  expect(Quiet).toHaveBeenCalledWith({ runs: workRuns }, undefined);
  expect(Object.keys(JSON.parse(window.localStorage.getItem('atlas.features.unlistedSince')!))).toEqual(['gone']);
});

it('leaves the app and the other features standing when one throws or never arrives, and reports its id', async () => {
  const fault = new Error('no such folder');
  listed.features = [
    { id: 'broken', shell: () => { throw fault; } },
    { id: 'missing', shell: lazy(() => Promise.reject(new Error('no such file'))) },
    { id: 'late', shell: lazy(() => Promise.resolve({ default: () => <p>late feature</p> })) },
    { id: 'sound', shell: () => <p>sound feature</p> },
  ];
  await act(async () => void render(<><p>the app</p><FeatureSeats /></>));
  for (const text of ['the app', 'sound feature', 'late feature']) expect(screen.getByText(text)).toBeInTheDocument();
  expect(report.mock.calls.map(([, error, from]) => [error.message, from]).sort()).toEqual([
    ['no such file', 'feature missing'],
    ['no such folder', 'feature broken'],
  ]);
});
