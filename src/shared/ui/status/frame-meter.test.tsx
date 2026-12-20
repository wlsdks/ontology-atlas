import { render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
});
