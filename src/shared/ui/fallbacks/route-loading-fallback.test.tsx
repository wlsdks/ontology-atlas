import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import koMessages from '../../../../messages/ko.json';
import { RouteLoadingFallback } from './route-loading-fallback';

/**
 * The placeholder establishes `#main` at once and states the one fact it knows, never progress
 * it cannot measure.
 */
function renderFallback() {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <RouteLoadingFallback />
    </IntlProvider>,
  );
}

describe('RouteLoadingFallback', () => {
  it('server-renders the reading mark running inside the same delayed status before hydration', () => {
    const html = renderToString(
      <IntlProvider locale="ko" timeZone="Asia/Seoul" messages={koMessages}>
        <RouteLoadingFallback />
      </IntlProvider>,
    );
    expect(html).toContain('data-reading-motion="running"');
    expect(html).toContain('route-loading-in');
    expect(html).toContain(koMessages.nav.surfaceLoading);
  });

  it('establishes the #main landmark and marks it busy', () => {
    renderFallback();
    const main = screen.getByTestId('route-loading-fallback');
    expect(main.id).toBe('main');
    expect(main.tagName).toBe('MAIN');
    expect(main).toHaveAttribute('aria-busy', 'true');
  });

  it('carries the marker that keeps the focus manager from treating it as a destination', () => {
    renderFallback();
    expect(screen.getByTestId('route-loading-fallback')).toHaveAttribute(
      'data-route-loading',
      'true',
    );
  });

  it('states one plain sentence instead of a blank screen', () => {
    renderFallback();
    const status = screen.getByRole('status');
    expect(status.textContent?.trim()).toBe(koMessages.nav.surfaceLoading);
    expect(screen.getAllByTestId('ontology-reading-mark')).toHaveLength(1);
    expect(status).toContainElement(screen.getByTestId('ontology-reading-mark'));
  });

  it('draws no fake progress bar or percentage', () => {
    const { container } = renderFallback();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    const announcedDrawings = [...container.querySelectorAll('svg')].filter((svg) => !svg.closest('[aria-hidden="true"]'));
    expect(announcedDrawings).toEqual([]);
    expect(container.textContent).not.toMatch(/%/);
  });

  it('delays the status line so a fast arrival does not flash it', () => {
    renderFallback();
    expect(screen.getByRole('status').className).toContain('route-loading-in');
  });
});
