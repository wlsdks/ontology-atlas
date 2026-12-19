import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import { AgentDockFrame } from './AgentDockFrame';

/*
 * A WKWebView behind another window runs no animation frame and no transition. These hold that
 * the session still may start there: frames never fire and no `transitionend` arrives.
 */
function dock(open: boolean, composer = false) {
  return (
    <IntlProvider locale="ko" messages={koMessages}>
      <AgentDockFrame
        open={open}
        onClose={() => {}}
        chatWidth={{ width: 420, setWidth: () => {}, commitWidth: () => {} }}
        frameTestId="dock-frame"
        surfaceTestId="dock-surface"
        rightDock="test-agent"
        eyebrowIcon={null}
        eyebrowLabel="Test"
      >
        {(sessionEnabled) => (
          <>
            <span data-testid="session">{String(sessionEnabled)}</span>
            {composer ? <div data-acp-composer><textarea aria-label="message" /></div> : null}
          </>
        )}
      </AgentDockFrame>
    </IntlProvider>
  );
}

function windowIsDockColumnWide(wide: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: wide && query === '(min-width: 1280px)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the agent dock settles in a window that draws no frames', () => {
  it('opened beside the page, it settles though the width transition never ends', () => {
    windowIsDockColumnWide(true);
    const { rerender } = render(dock(false));
    rerender(dock(true));
    expect(screen.getByTestId('session').textContent).toBe('false');
    act(() => vi.runAllTimers());
    expect(screen.getByTestId('session').textContent).toBe('true');
  });

  it('opened over the page, it settles though the next frame never comes', () => {
    windowIsDockColumnWide(false);
    const { rerender } = render(dock(false));
    rerender(dock(true));
    act(() => vi.runAllTimers());
    expect(screen.getByTestId('session').textContent).toBe('true');
  });

  it('born open, it settles though the next frame never comes', () => {
    windowIsDockColumnWide(true);
    render(dock(true));
    act(() => vi.runAllTimers());
    expect(screen.getByTestId('session').textContent).toBe('true');
  });
});

describe('the agent dock over the page takes focus', () => {
  it('waits for its enter animation to show the message box, then focuses it', () => {
    windowIsDockColumnWide(false);
    let shown = false;
    Object.defineProperty(HTMLElement.prototype, 'checkVisibility', { configurable: true, value: () => shown });
    try {
      const { rerender } = render(dock(false, true));
      rerender(dock(true, true));
      act(() => vi.runAllTimers());
      const box = screen.getByRole('textbox', { name: 'message' });
      expect(box).not.toHaveFocus();

      shown = true;
      fireEvent.animationEnd(screen.getByTestId('dock-surface'));
      expect(box).toHaveFocus();
    } finally {
      delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility;
    }
  });
});
