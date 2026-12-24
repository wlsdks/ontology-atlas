import { act, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeFrameMeter } from '@/shared/lib/preferences/canvas-appearance-preferences';

import { FrameMeter } from './frame-meter';
import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';

function renderMeter(locale: 'en' | 'ko' = 'en') {
  return render(
    <IntlProvider locale={locale} messages={locale === 'en' ? en : ko}>
      <FrameMeter />
    </IntlProvider>,
  );
}

/** A diagnostic that slows what it diagnoses measures itself, so off must mean absent. */
describe('FrameMeter', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('never requests an animation frame while off', () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    renderMeter();
    expect(raf).not.toHaveBeenCalled();
  });

  it('reads out the frames delivered once it is switched on', () => {
    writeFrameMeter(true);
    let frame: FrameRequestCallback = () => {};
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((next) => {
      frame = next;
      return 1;
    });
    // The meter reads the clock as it mounts: a moving one adds the time a busy computer took to the first gap.
    const start = 1_000;
    vi.spyOn(performance, 'now').mockReturnValue(start);
    renderMeter();
    act(() => {
      for (let at = 1; at <= 20; at += 1) frame(start + at * 20);
    });
    expect(screen.getByText(/\b50\b/)).toBeInTheDocument();
  });
});
