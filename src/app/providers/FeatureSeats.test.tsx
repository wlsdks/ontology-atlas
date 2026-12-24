import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { workRuns } from '@/features/work-run';

import { FeatureSeats } from './FeatureSeats';

const Shell = vi.hoisted(() => vi.fn(() => null));
vi.mock('@/features/listed', () => ({ FEATURES: [{ id: 'probe', shell: Shell }, { id: 'quiet' }] }));

afterEach(() => window.localStorage.clear());

it('mounts what a listed feature keeps on every screen, and starts the count of one that left the list', () => {
  window.localStorage.setItem('atlas.feature.probe.sound', 'off');
  window.localStorage.setItem('atlas.feature.gone.sound', 'off');
  render(<FeatureSeats />);
  expect(Shell).toHaveBeenCalledWith({ runs: workRuns }, undefined);
  expect(Object.keys(JSON.parse(window.localStorage.getItem('atlas.features.unlistedSince')!))).toEqual(['gone']);
});
