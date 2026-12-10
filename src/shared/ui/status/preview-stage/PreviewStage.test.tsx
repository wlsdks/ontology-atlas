import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PreviewStage } from './PreviewStage';
import { runEnd } from './preview-clock';
import { SPECIMENS, type SpecimenName } from './specimens/registry';
import en from '../../../../../messages/en.json';

const reducedMotion = vi.hoisted(() => ({ value: false }));
vi.mock('@/shared/lib/render-timing/use-prefers-reduced-motion', () => ({ usePrefersReducedMotion: () => reducedMotion.value }));

class StillResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** A host: it reads the plate's words and hands them in. */
function Host({ specimen }: { specimen: SpecimenName }) {
  const preview = useTranslations('previewStage');
  return <PreviewStage specimen={specimen} copy={preview} folder={{ name: 'storefront', path: '/source/storefront' }} title="See it" body="Choose it once."
    action={<button type="button">Choose storefront</button>} link={<button type="button">Another</button>} />;
}

function renderStage(specimen: SpecimenName) {
  return render(<IntlProvider locale="en" messages={en}><Host specimen={specimen} /></IntlProvider>);
}

describe('PreviewStage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', StillResizeObserver);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    reducedMotion.value = false;
  });

  it.each(['merge', 'harness', 'workshop'] as const)('labels the %s plate a sample and offers one action', (specimen) => {
    renderStage(specimen);
    const stage = screen.getByTestId('preview-stage');
    expect(stage.dataset.specimen).toBe(specimen);
    expect(screen.getByText('Sample')).toBeTruthy();
    expect(screen.getByRole('img', { name: en.previewStage.plateLabel })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'See it' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Choose storefront' })).toHaveLength(1);
    expect(screen.getByText('/source/storefront')).toBeTruthy();
  });

  it('rests after its one arrival, and hovering or focusing the action moves nothing', () => {
    renderStage('harness');
    const stage = screen.getByTestId('preview-stage');
    expect(stage.dataset.resting).toBe('false');
    act(() => { vi.advanceTimersByTime(runEnd(SPECIMENS.harness.timeline, 'arrive')); });
    expect(stage.dataset.resting).toBe('true');
    const action = stage.querySelector('[data-feature-stage-action]')!;
    fireEvent.pointerEnter(action);
    fireEvent.focus(screen.getByRole('button', { name: 'Choose storefront' }));
    expect(stage.dataset.resting).toBe('true');
    expect(stage.querySelector('figure')?.dataset.previewRun).toBe('still');
  });

  it('shows no count until something has landed, then the full count at rest', () => {
    renderStage('merge');
    const stage = screen.getByTestId('preview-stage');
    const headline = stage.querySelector('[data-merge-count]')!;
    expect(headline.className).toContain('opacity-0');
    act(() => { vi.advanceTimersByTime(runEnd(SPECIMENS.merge.timeline, 'arrive')); });
    expect(headline.className).not.toContain('opacity-0');
    expect(headline.textContent).toBe('14');
  });

  it('hides each lane count until its first row lands', () => {
    renderStage('harness');
    const counts = [...screen.getByTestId('preview-stage').querySelectorAll('[data-lane-count]')];
    expect(counts.every(count => count.className.includes('opacity-0'))).toBe(true);
    act(() => { vi.advanceTimersByTime(runEnd(SPECIMENS.harness.timeline, 'arrive')); });
    expect(counts.map(count => [count.textContent, count.className.includes('opacity-0')])).toEqual([['4', false], ['2', false], ['3', false]]);
  });

  it('keeps the folder line\'s place until a folder arrives, without remounting the plate', () => {
    function Late({ folder }: { folder?: string }) {
      const preview = useTranslations('previewStage');
      return <PreviewStage specimen="workshop" copy={preview} reserveFolderLine folder={folder ? { name: 'storefront', path: folder } : undefined}
        title="See it" action={<button type="button">Choose</button>} />;
    }
    const view = render(<IntlProvider locale="en" messages={en}><Late /></IntlProvider>);
    const plate = screen.getByRole('img');
    expect(view.container.querySelector('[data-preview-folder="reserved"]')).toBeTruthy();
    view.rerender(<IntlProvider locale="en" messages={en}><Late folder="/source/storefront" /></IntlProvider>);
    expect(view.container.querySelector('[data-preview-folder="reserved"]')).toBeNull();
    expect(screen.getByText('/source/storefront').closest('p')?.className).toContain('preview-stage-rest-in');
    expect(screen.getByRole('img')).toBe(plate);
  });

  it('shows the rest frame with full counts under reduced motion', () => {
    reducedMotion.value = true;
    renderStage('harness');
    const stage = screen.getByTestId('preview-stage');
    expect(stage.dataset.resting).toBe('true');
    const animated = ['rest-in', 'draw', 'fade', 'write', 'lift-out', 'carry', 'bar-out', 'head', 'head-out', 'drop', 'trace', 'settle', 'wipe'];
    expect(stage.querySelector(animated.map(part => `.preview-stage-${part}`).join(', '))).toBeNull();
    const counts = [...stage.querySelectorAll('[data-lane-count]')].map(node => node.textContent);
    expect(counts).toEqual(['4', '2', '3']);
  });
});
